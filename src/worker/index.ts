import { z } from 'zod'
import { Hono } from 'hono'
import { bodyLimit } from 'hono/body-limit'
import { HTTPException } from 'hono/http-exception'
import {
  callNext,
  callTicket,
  createService,
  createVenue,
  ensureSchema,
  getTicket,
  getVenueState,
  joinQueue,
  listVenues,
  setPriority,
  setTicketStatus,
  updateService,
  type Bindings,
} from './db'
import type { ApiError } from '../shared'

const app = new Hono<{ Bindings: Bindings }>()

const error = (code: string, message: string): ApiError => ({
  error: { code, message },
})

app.use(
  '/api/*',
  bodyLimit({
    maxSize: 32 * 1024,
    onError: (c) =>
      c.json(error('body_too_large', 'Request body exceeds 32 KB.'), 413),
  }),
)

app.use('/api/*', async (c, next) => {
  await next()
  c.header('Cache-Control', 'no-store')
})


const joinSchema = z
  .object({
    serviceId: z.string().trim().min(1).max(80),
    name: z.string().trim().max(40).optional(),
    priority: z.boolean().optional(),
  })
  .strict()

const venueSchema = z
  .object({
    name: z.string().trim().min(2).max(80),
    kind: z.enum(['Clinic', 'Salon', 'Government', 'Other']),
    address: z.string().trim().min(5).max(120),
    hours: z.string().trim().min(3).max(60),
    serviceName: z.string().trim().min(2).max(60),
    avgMinutes: z.number().int().min(1).max(240),
    description: z.string().trim().max(160).optional(),
  })
  .strict()

const prioritySchema = z.object({ priority: z.boolean() }).strict()

const statusSchema = z
  .object({ status: z.enum(['done', 'skipped', 'cancelled']) })
  .strict()

const patchSchema = z
  .object({
    avgMinutes: z.number().int().min(1).max(240).optional(),
    active: z.boolean().optional(),
  })
  .strict()

const serviceSchema = z
  .object({
    name: z.string().trim().min(2).max(60),
    description: z.string().trim().max(160).optional(),
    avgMinutes: z.number().int().min(1).max(240),
  })
  .strict()

async function parsed<T extends z.ZodType>(
  request: Request,
  schema: T,
): Promise<z.infer<T> | null> {
  try {
    const result = schema.safeParse(await request.json())
    return result.success ? result.data : null
  } catch {
    return null
  }
}

app.get('/api/health', (c) => c.json({ ok: true }))

app.use('/api/*', async (c, next) => {
  if (c.env?.DB) await ensureSchema(c.env.DB)
  await next()
})

app.get('/api/venues', async (c) => {
  return c.json({ venues: await listVenues(c.env.DB) })
})

app.post('/api/venues', async (c) => {
  const input = await parsed(c.req.raw, venueSchema)
  if (!input)
    return c.json(
      error(
        'invalid_input',
        'Give the location a name, an address, opening hours and a first queue.',
      ),
      400,
    )
  const slug = await createVenue(c.env.DB, input)
  return c.json({ slug }, 201)
})

app.get('/api/venues/:slug', async (c) => {
  const state = await getVenueState(c.env.DB, c.req.param('slug'))
  if (!state) return c.json(error('not_found', 'Venue not found.'), 404)
  return c.json(state)
})

app.post('/api/venues/:slug/tickets', async (c) => {
  const input = await parsed(c.req.raw, joinSchema)
  if (!input)
    return c.json(
      error('invalid_input', 'Choose a service to join its queue.'),
      400,
    )
  const ticket = await joinQueue(
    c.env.DB,
    c.req.param('slug'),
    input.serviceId,
    input.name,
    input.priority,
  )
  if (!ticket)
    return c.json(
      error(
        'not_available',
        'That queue is not open, or the service does not exist.',
      ),
      409,
    )
  return c.json({ ticket }, 201)
})

app.post('/api/venues/:slug/services', async (c) => {
  const input = await parsed(c.req.raw, serviceSchema)
  if (!input)
    return c.json(
      error('invalid_input', 'Give the queue a name and an average time.'),
      400,
    )
  const created = await createService(c.env.DB, c.req.param('slug'), input)
  if (!created) return c.json(error('not_found', 'Venue not found.'), 404)
  const state = await getVenueState(c.env.DB, c.req.param('slug'))
  return c.json(state, 201)
})

app.get('/api/tickets/:code', async (c) => {
  const ticket = await getTicket(c.env.DB, c.req.param('code'))
  if (!ticket) return c.json(error('not_found', 'Ticket not found.'), 404)
  return c.json({ ticket })
})

app.post('/api/services/:id/next', async (c) => {
  const result = await callNext(c.env.DB, c.req.param('id'))
  if (!result)
    return c.json(error('not_found', 'That queue does not exist.'), 404)
  return c.json(result)
})

app.post('/api/tickets/:id/call', async (c) => {
  const result = await callTicket(c.env.DB, c.req.param('id'))
  if (!result) return c.json(error('not_found', 'Ticket not found.'), 404)
  return c.json(result)
})

app.post('/api/tickets/:id/priority', async (c) => {
  const input = await parsed(c.req.raw, prioritySchema)
  if (!input)
    return c.json(error('invalid_input', 'Send `priority: true` or `false`.'), 400)
  const updated = await setPriority(
    c.env.DB,
    c.req.param('id'),
    input.priority,
  )
  if (!updated) return c.json(error('not_found', 'Ticket not found.'), 404)
  return c.json({ ok: true })
})

app.post('/api/tickets/:id/status', async (c) => {
  const input = await parsed(c.req.raw, statusSchema)
  if (!input)
    return c.json(error('invalid_input', 'Unknown ticket status.'), 400)
  const updated = await setTicketStatus(
    c.env.DB,
    c.req.param('id'),
    input.status,
  )
  if (!updated) return c.json(error('not_found', 'Ticket not found.'), 404)
  return c.json({ ok: true })
})

app.patch('/api/services/:id', async (c) => {
  const input = await parsed(c.req.raw, patchSchema)
  if (!input)
    return c.json(
      error('invalid_input', 'Send an average time or an open flag.'),
      400,
    )
  const updated = await updateService(c.env.DB, c.req.param('id'), input)
  if (!updated) return c.json(error('not_found', 'Queue not found.'), 404)
  return c.json({ ok: true })
})

app.notFound((c) => {
  if (c.req.path === '/api' || c.req.path.startsWith('/api/'))
    return c.json(error('not_found', 'Endpoint not found.'), 404)
  return c.env.ASSETS.fetch(c.req.raw)
})

app.onError((cause, c) => {
  if (cause instanceof HTTPException)
    return c.json(
      error('invalid_request', 'The request could not be processed.'),
      cause.status,
    )
  console.error(cause)
  return c.json(
    error('internal_error', 'Something went wrong. Please try again.'),
    500,
  )
})

export default app
