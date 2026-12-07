import { z } from 'zod'
import { Hono } from 'hono'
import { bodyLimit } from 'hono/body-limit'
import { HTTPException } from 'hono/http-exception'
import { deleteCookie, getCookie, setCookie } from 'hono/cookie'
import type { Context } from 'hono'
import { verifyPassword } from './auth'
import {
  callNext,
  callTicket,
  clearAttempts,
  createService,
  createUser,
  createVenue,
  credentialsFor,
  endSession,
  ensureSchema,
  getTicket,
  getVenueState,
  joinQueue,
  listVenues,
  ownedVenues,
  ownsService,
  ownsTicket,
  ownsVenue,
  recordAttempt,
  setPriority,
  setTicketStatus,
  retryAfter,
  startSession,
  updateService,
  userForSession,
  type Bindings,
} from './db'
import type { ApiError, SessionUser } from '../shared'

type Env = {
  Bindings: Bindings
  Variables: { user: SessionUser | null }
}

const app = new Hono<Env>()

const SESSION_COOKIE = 'ql_session'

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

const emailSchema = z
  .string()
  .trim()
  .max(160)
  .regex(/^[^\s@]+@[^\s@]+\.[^\s@]+$/, 'Enter a valid email address.')

const signInSchema = z
  .object({
    email: emailSchema,
    password: z.string().min(8).max(200),
  })
  .strict()

const signUpSchema = z
  .object({
    name: z.string().trim().min(2).max(60),
    email: emailSchema,
    password: z.string().min(8).max(200),
  })
  .strict()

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

function clientIp(c: Context<Env>): string {
  const forwarded = c.req.header('x-forwarded-for')?.split(',')[0]?.trim()
  return c.req.header('cf-connecting-ip') ?? forwarded ?? 'local'
}

async function issueSession(c: Context<Env>, userId: string): Promise<void> {
  const token = await startSession(c.env.DB, userId)
  setCookie(c, SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: 'Lax',
    path: '/',
    maxAge: 30 * 24 * 60 * 60,
    secure: new URL(c.req.url).protocol === 'https:',
  })
}

app.get('/api/health', (c) => c.json({ ok: true }))

app.use('/api/*', async (c, next) => {
  if (c.env?.DB) await ensureSchema(c.env.DB)
  await next()
})

app.use('/api/*', async (c, next) => {
  // Cookies travel with cross-site requests, so reject state changes that a
  // browser reports as coming from another origin.
  if (c.req.method !== 'GET' && c.req.method !== 'HEAD') {
    const origin = c.req.header('origin')
    if (origin && origin !== new URL(c.req.url).origin)
      return c.json(
        error('bad_origin', 'Cross-origin request rejected.'),
        403,
      )
  }
  const token = getCookie(c, SESSION_COOKIE)
  c.set(
    'user',
    token && c.env?.DB ? await userForSession(c.env.DB, token) : null,
  )
  await next()
})

app.get('/api/session', async (c) => {
  const user = c.get('user')
  return c.json({
    user,
    venues: user ? await ownedVenues(c.env.DB, user.id) : [],
  })
})

app.post('/api/auth/signup', async (c) => {
  const input = await parsed(c.req.raw, signUpSchema)
  if (!input)
    return c.json(
      error(
        'invalid_input',
        'Enter a name, a valid email and a password of at least 8 characters.',
      ),
      400,
    )

  const ip = clientIp(c)
  const retry = await retryAfter(c.env.DB, 'signup', input.email, ip)
  if (retry > 0) {
    c.header('Retry-After', String(retry))
    const minutes = Math.max(1, Math.ceil(retry / 60))
    return c.json(
      error(
        'rate_limited',
        `Too many sign-up attempts. Try again in ${minutes} ${minutes === 1 ? 'minute' : 'minutes'}.`,
      ),
      429,
    )
  }

  const user = await createUser(c.env.DB, input)
  // A successful sign-up counts too: otherwise an attacker could create
  // unlimited accounts simply by never failing.
  await recordAttempt(c.env.DB, 'signup', input.email, ip)
  if (!user)
    return c.json(
      error('email_taken', 'An account with that email already exists.'),
      409,
    )
  await issueSession(c, user.id)
  return c.json({ user }, 201)
})

app.post('/api/auth/signin', async (c) => {
  const input = await parsed(c.req.raw, signInSchema)
  if (!input)
    return c.json(
      error('invalid_input', 'Enter your email and password.'),
      400,
    )

  const ip = clientIp(c)
  const retry = await retryAfter(c.env.DB, 'signin', input.email, ip)
  if (retry > 0) {
    c.header('Retry-After', String(retry))
    const minutes = Math.max(1, Math.ceil(retry / 60))
    return c.json(
      error(
        'rate_limited',
        `Too many sign-in attempts. Try again in ${minutes} ${minutes === 1 ? 'minute' : 'minutes'}.`,
      ),
      429,
    )
  }

  const record = await credentialsFor(c.env.DB, input.email)
  const valid =
    record &&
    (await verifyPassword(input.password, record.salt, record.hash))
  if (!record || !valid) {
    await recordAttempt(c.env.DB, 'signin', input.email, ip)
    return c.json(
      error('invalid_credentials', 'Email or password is incorrect.'),
      401,
    )
  }

  await clearAttempts(c.env.DB, 'signin', input.email, ip)
  await issueSession(c, record.user.id)
  return c.json({ user: record.user })
})

app.post('/api/auth/signout', async (c) => {
  const token = getCookie(c, SESSION_COOKIE)
  if (token) await endSession(c.env.DB, token)
  deleteCookie(c, SESSION_COOKIE, { path: '/' })
  return c.json({ ok: true })
})

app.get('/api/venues', async (c) => {
  return c.json({ venues: await listVenues(c.env.DB) })
})

app.post('/api/venues', async (c) => {
  const user = c.get('user')
  if (!user)
    return c.json(
      error('unauthorized', 'Sign in to register a location.'),
      401,
    )
  const input = await parsed(c.req.raw, venueSchema)
  if (!input)
    return c.json(
      error(
        'invalid_input',
        'Give the location a name, an address, opening hours and a first queue.',
      ),
      400,
    )
  const slug = await createVenue(c.env.DB, input, user.id)
  return c.json({ slug }, 201)
})

app.get('/api/venues/:slug', async (c) => {
  const slug = c.req.param('slug')
  const user = c.get('user')
  const showNames = Boolean(
    user && (await ownsVenue(c.env.DB, user.id, slug)),
  )
  const state = await getVenueState(c.env.DB, slug, showNames)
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
  const user = c.get('user')
  if (!user)
    return c.json(error('unauthorized', 'Sign in to add a queue.'), 401)
  if (!(await ownsVenue(c.env.DB, user.id, c.req.param('slug'))))
    return c.json(
      error('forbidden', 'You do not manage this location.'),
      403,
    )
  const input = await parsed(c.req.raw, serviceSchema)
  if (!input)
    return c.json(
      error('invalid_input', 'Give the queue a name and an average time.'),
      400,
    )
  const created = await createService(c.env.DB, c.req.param('slug'), input)
  if (!created) return c.json(error('not_found', 'Venue not found.'), 404)
  const state = await getVenueState(c.env.DB, c.req.param('slug'), true)
  return c.json(state, 201)
})

app.get('/api/tickets/:code', async (c) => {
  const ticket = await getTicket(c.env.DB, c.req.param('code'))
  if (!ticket) return c.json(error('not_found', 'Ticket not found.'), 404)
  return c.json({ ticket })
})

app.post('/api/services/:id/next', async (c) => {
  const user = c.get('user')
  if (!user)
    return c.json(
      error('unauthorized', 'Sign in to call the next ticket.'),
      401,
    )
  if (!(await ownsService(c.env.DB, user.id, c.req.param('id'))))
    return c.json(error('forbidden', 'You do not manage this queue.'), 403)
  const result = await callNext(c.env.DB, c.req.param('id'))
  if (!result)
    return c.json(error('not_found', 'That queue does not exist.'), 404)
  return c.json(result)
})

app.post('/api/tickets/:id/call', async (c) => {
  const user = c.get('user')
  if (!user)
    return c.json(error('unauthorized', 'Sign in to call a ticket.'), 401)
  if (!(await ownsTicket(c.env.DB, user.id, c.req.param('id'))))
    return c.json(error('forbidden', 'You do not manage this queue.'), 403)
  const result = await callTicket(c.env.DB, c.req.param('id'))
  if (!result) return c.json(error('not_found', 'Ticket not found.'), 404)
  return c.json(result)
})

app.post('/api/tickets/:id/priority', async (c) => {
  const user = c.get('user')
  if (!user)
    return c.json(error('unauthorized', 'Sign in to change a ticket.'), 401)
  if (!(await ownsTicket(c.env.DB, user.id, c.req.param('id'))))
    return c.json(error('forbidden', 'You do not manage this queue.'), 403)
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
  const user = c.get('user')
  if (!user)
    return c.json(error('unauthorized', 'Sign in to update a ticket.'), 401)
  if (!(await ownsTicket(c.env.DB, user.id, c.req.param('id'))))
    return c.json(error('forbidden', 'You do not manage this queue.'), 403)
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
  const user = c.get('user')
  if (!user)
    return c.json(error('unauthorized', 'Sign in to edit a queue.'), 401)
  if (!(await ownsService(c.env.DB, user.id, c.req.param('id'))))
    return c.json(error('forbidden', 'You do not manage this queue.'), 403)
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
