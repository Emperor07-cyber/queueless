import { beforeEach, expect, test } from 'bun:test'
import { Database } from 'bun:sqlite'
import app from '../src/worker/index'
import { recordAttempt } from '../src/worker/db'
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
  sqlite.exec('DELETE FROM auth_attempts')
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
    .prepare('SELECT count FROM auth_attempts WHERE key = ?')
    .get(`signin:email:${email}`)
  expect(row).toBeNull()

  // Without the reset this sequence would cross five failures and 429.
  expect(await failAttempts(email, 3)).toEqual([401, 401, 401])
})

test('stale attempt rows are pruned when a new failure is recorded', async () => {
  await recordAttempt(db as never, 'signin', 'stale@example.test', '10.0.0.1')
  const hourAgo = Date.now() - 60 * 60_000
  sqlite
    .prepare('UPDATE auth_attempts SET first_at = ?, last_at = ?')
    .run(hourAgo, hourAgo)

  await recordAttempt(db as never, 'signin', 'fresh@example.test', '10.0.0.2')

  const keys = (
    sqlite.prepare('SELECT key FROM auth_attempts').all() as Array<{
      key: string
    }>
  ).map((row) => row.key)

  expect(keys).not.toContain('signin:email:stale@example.test')
  expect(keys).not.toContain('signin:ip:10.0.0.1')
  expect(keys).toContain('signin:email:fresh@example.test')
  expect(keys).toContain('signin:ip:10.0.0.2')
})

const signUp = (name: string, email: string, password: string) =>
  app.request(
    '/api/auth/signup',
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name, email, password }),
    },
    env,
  )

test('sign-up is limited per IP and successes count toward it', async () => {
  const statuses: number[] = []
  for (let index = 0; index < 5; index += 1)
    statuses.push(
      (await signUp(`Staff ${index}`, `spam${index}@example.test`, 'spam-pass-123')).status,
    )
  expect(statuses).toEqual([201, 201, 201, 201, 201])

  const blocked = await signUp('Staff 5', 'spam5@example.test', 'spam-pass-123')
  expect(blocked.status).toBe(429)
  expect(Number(blocked.headers.get('retry-after'))).toBeGreaterThan(0)
  expect(await blocked.json()).toMatchObject({
    error: { code: 'rate_limited' },
  })
})

test('stale sign-up attempt rows are pruned too', async () => {
  await recordAttempt(db as never, 'signup', 'old@example.test', '10.0.0.9')
  const twoHoursAgo = Date.now() - 2 * 60 * 60_000
  sqlite
    .prepare('UPDATE auth_attempts SET first_at = ?, last_at = ?')
    .run(twoHoursAgo, twoHoursAgo)

  await recordAttempt(db as never, 'signup', 'new@example.test', '10.0.0.10')

  const keys = (
    sqlite.prepare('SELECT key FROM auth_attempts').all() as Array<{
      key: string
    }>
  ).map((row) => row.key)

  expect(keys).not.toContain('signup:email:old@example.test')
  expect(keys).not.toContain('signup:ip:10.0.0.9')
  expect(keys).toContain('signup:email:new@example.test')
})
