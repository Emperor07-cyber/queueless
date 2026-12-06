import { expect, test } from 'bun:test'
import app from '../src/worker/index'

test('health check answers without touching the queue database', async () => {
  const response = await app.request('/api/health')
  expect(response.status).toBe(200)
  expect(await response.json()).toEqual({ ok: true })
  expect(response.headers.get('cache-control')).toBe('no-store')
})

test('unknown API routes return a JSON error', async () => {
  const response = await app.request('/api/missing')
  expect(response.status).toBe(404)
  expect(await response.json()).toMatchObject({
    error: { code: 'not_found' },
  })
})
