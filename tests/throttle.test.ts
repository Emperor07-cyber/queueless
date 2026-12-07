import { beforeEach, expect, test } from 'bun:test'
import { Database } from 'bun:sqlite'
import app from '../src/worker/index'
import { recordSignInFailure } from '../src/worker/db'
import { SqliteD1 } from './helpers/sqlite-d1'

const sqlite = new Database(':memory:')
const db = new SqliteD1(sqlite)
const env = { DB: db } as never

const signIn = (email: string, password: string) =>
  app.request(
    '/api/auth/signin',
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password }),
    },
    env,
  )

const failAttempts = async (email: string, times: number) => {
  const statuses: number[] = []
  for (let index = 0; index < times; index += 1)
    statuses.push((await signIn(email, 'wrongpass123')).status)
  return statuses
}

// First request creates the schema and seeds the demo staff account.
await app.request('/api/session', {}, env)

beforeEach(() => {
  sqlite.exec('DELETE FROM signin_attempts')
})

test('repeated failures hit the limit and answer 429 with Retry-After', async () => {
  const email = 'throttled@example.test'

  expect(await failAttempts(email, 5)).toEqual([401, 401, 401, 401, 401])

  const blocked = await signIn(email, 'wrongpass123')
  expect(blocked.status).toBe(429)

  const retryAfter = Number(blocked.headers.get('retry-after'))
  expect(retryAfter).toBeGreaterThan(0)
  expect(retryAfter).toBeLessThanOrEqual(15 * 60)

  expect(await blocked.json()).toMatchObject({
    error: { code: 'rate_limited' },
  })
})

test('a successful sign-in clears that email and IP counters', async () => {
  const email = 'staff@queueless.test'

  expect(await failAttempts(email, 3)).toEqual([401, 401, 401])

  const success = await signIn(email, 'queueless-demo')
  expect(success.status).toBe(200)

  const row = sqlite
    .prepare('SELECT count FROM signin_attempts WHERE key = ?')
    .get(`email:${email}`)
  expect(row).toBeNull()

  // Without the reset this sequence would cross five failures and 429.
  expect(await failAttempts(email, 3)).toEqual([401, 401, 401])
})

test('stale attempt rows are pruned when a new failure is recorded', async () => {
  await recordSignInFailure(db as never, 'stale@example.test', '10.0.0.1')
  const hourAgo = Date.now() - 60 * 60_000
  sqlite
    .prepare('UPDATE signin_attempts SET first_at = ?, last_at = ?')
    .run(hourAgo, hourAgo)

  await recordSignInFailure(db as never, 'fresh@example.test', '10.0.0.2')

  const keys = (
    sqlite.prepare('SELECT key FROM signin_attempts').all() as Array<{
      key: string
    }>
  ).map((row) => row.key)

  expect(keys).not.toContain('email:stale@example.test')
  expect(keys).not.toContain('ip:10.0.0.1')
  expect(keys).toContain('email:fresh@example.test')
  expect(keys).toContain('ip:10.0.0.2')
})
