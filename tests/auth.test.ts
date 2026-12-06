import { expect, test } from 'bun:test'
import app from '../src/worker/index'
import {
  hashPassword,
  randomToken,
  sha256,
  verifyPassword,
} from '../src/worker/auth'

type Row = Record<string, unknown>
type Handler = [RegExp, Row]

/* The Worker talks to D1 through a small query surface. This stub answers the
   few lookups the auth and ownership guards need, which lets the HTTP layer be
   tested without a real database. */
class FakeDB {
  private firsts: Handler[]

  constructor(extra: Handler[] = []) {
    this.firsts = [
      ...extra,
      [/COUNT\(\*\) AS count FROM users/, { count: 1 }],
      [/COUNT\(\*\) AS count FROM tickets/, { count: 1 }],
      [/FROM sessions s/, { id: 'u-owner', name: 'Owner', email: 'owner@test' }],
    ]
  }

  prepare(sql: string) {
    const statement = {
      bind: () => statement,
      first: async () => this.match(sql),
      all: async () => ({ results: [], success: true, meta: {} }),
      run: async () => ({ success: true, meta: {} }),
    }
    return statement
  }

  batch = async (statements: unknown[]) =>
    statements.map(() => ({ success: true, meta: {} }))

  exec = async () => ({ count: 0, duration: 0 })

  private match(sql: string): Row | null {
    for (const [pattern, row] of this.firsts) if (pattern.test(sql)) return row
    return null
  }
}

const env = (db: FakeDB) => ({ DB: db }) as never
const signedIn = { Cookie: 'ql_session=test-token' }

test('passwords are salted, stretched and verified', async () => {
  const first = await hashPassword('correct horse battery staple')
  const second = await hashPassword('correct horse battery staple')

  expect(first.hash).not.toBe(second.hash)
  expect(first.salt).not.toBe(second.salt)
  expect(first.hash).not.toContain('horse')
  expect(first.hash.length).toBeGreaterThan(20)

  expect(
    await verifyPassword('correct horse battery staple', first.salt, first.hash),
  ).toBe(true)
  expect(await verifyPassword('wrong password', first.salt, first.hash)).toBe(
    false,
  )
  expect(
    await verifyPassword('correct horse battery staple', second.salt, first.hash),
  ).toBe(false)
})

test('session tokens are random and their digests are stable', async () => {
  const first = randomToken()
  const second = randomToken()
  expect(first).not.toBe(second)
  expect(first.length).toBeGreaterThan(30)
  expect(first).not.toContain('=')

  const digest = await sha256(first)
  expect(digest).toBe(await sha256(first))
  expect(digest).not.toBe(await sha256(second))
  expect(digest).toMatch(/^[0-9a-f]{64}$/)
})

test('anonymous staff mutations are rejected with 401', async () => {
  const next = await app.request(
    '/api/services/s-clinic-walkin/next',
    { method: 'POST' },
    env(new FakeDB()),
  )
  expect(next.status).toBe(401)
  expect(await next.json()).toMatchObject({
    error: { code: 'unauthorized' },
  })

  const register = await app.request(
    '/api/venues',
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'Anonymous Clinic',
        kind: 'Clinic',
        address: '1 Nowhere Street',
        hours: 'Mon–Fri',
        serviceName: 'Queue',
        avgMinutes: 10,
      }),
    },
    env(new FakeDB()),
  )
  expect(register.status).toBe(401)
})

test('signed-in staff cannot act on a venue they do not own', async () => {
  const byTicket = await app.request(
    '/api/tickets/t-someone-else/status',
    {
      method: 'POST',
      headers: { ...signedIn, 'Content-Type': 'application/json' },
      body: JSON.stringify({ status: 'done' }),
    },
    env(new FakeDB()),
  )
  expect(byTicket.status).toBe(403)
  expect(await byTicket.json()).toMatchObject({
    error: { code: 'forbidden' },
  })

  const byService = await app.request(
    '/api/services/s-someone-else/next',
    { method: 'POST', headers: signedIn },
    env(new FakeDB()),
  )
  expect(byService.status).toBe(403)
})

test('the owning account passes the ownership guard', async () => {
  const db = new FakeDB([
    [/SELECT 1 AS hit FROM services s/, { hit: 1 }],
    [/SELECT id FROM services WHERE id/, { id: 's-1' }],
  ])

  const response = await app.request(
    '/api/services/s-1',
    {
      method: 'PATCH',
      headers: { ...signedIn, 'Content-Type': 'application/json' },
      body: JSON.stringify({ avgMinutes: 20 }),
    },
    env(db),
  )
  expect(response.status).toBe(200)
  expect(await response.json()).toEqual({ ok: true })
})
