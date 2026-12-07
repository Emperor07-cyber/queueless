import type {
  ServiceState,
  SessionUser,
  TicketSummary,
  TicketView,
  VenueState,
  VenueSummary,
} from '../shared'
import { hashPassword, randomToken, sha256 } from './auth'

export interface Bindings {
  DB: D1Database
  ASSETS: Fetcher
}

type VenueRow = {
  id: string
  slug: string
  name: string
  kind: 'Clinic' | 'Salon' | 'Government' | 'Other'
  address: string
  hours: string
  accent: string
  owner_id: string | null
}

type ServiceRow = {
  id: string
  venue_id: string
  name: string
  description: string
  prefix: string
  avg_minutes: number
  active: number
  sort: number
}

type TicketRow = {
  id: string
  code: string
  venue_id: string
  service_id: string
  number: number
  name: string | null
  status: 'waiting' | 'called' | 'done' | 'skipped' | 'cancelled'
  priority: number
  created_at: number
  called_at: number | null
  completed_at: number | null
}

type JoinedTicket = TicketRow & {
  service_name: string
  prefix: string
  avg_minutes: number
  venue_slug: string
  venue_name: string
  venue_kind: VenueRow['kind']
  venue_address: string
  venue_hours: string
}

const SCHEMA = `
CREATE TABLE IF NOT EXISTS venues (
  id TEXT PRIMARY KEY,
  slug TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  kind TEXT NOT NULL,
  address TEXT NOT NULL,
  hours TEXT NOT NULL,
  accent TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS services (
  id TEXT PRIMARY KEY,
  venue_id TEXT NOT NULL,
  name TEXT NOT NULL,
  description TEXT NOT NULL,
  prefix TEXT NOT NULL,
  avg_minutes INTEGER NOT NULL,
  active INTEGER NOT NULL DEFAULT 1,
  sort INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS tickets (
  id TEXT PRIMARY KEY,
  code TEXT NOT NULL UNIQUE,
  venue_id TEXT NOT NULL,
  service_id TEXT NOT NULL,
  number INTEGER NOT NULL,
  name TEXT,
  status TEXT NOT NULL DEFAULT 'waiting',
  priority INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  called_at INTEGER,
  completed_at INTEGER
);
CREATE INDEX IF NOT EXISTS idx_tickets_service ON tickets (service_id, status, created_at);
CREATE INDEX IF NOT EXISTS idx_tickets_venue ON tickets (venue_id, status, created_at);
CREATE INDEX IF NOT EXISTS idx_tickets_code ON tickets (code);
CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  password_salt TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions (user_id);
CREATE TABLE IF NOT EXISTS auth_attempts (
  key TEXT PRIMARY KEY,
  count INTEGER NOT NULL,
  first_at INTEGER NOT NULL,
  last_at INTEGER NOT NULL
);
`

/* Demo staff account: owns the three seeded venues only. Real accounts created
   through /register own the locations they create. */
const DEMO_EMAIL = 'staff@queueless.test'
const DEMO_PASSWORD = 'queueless-demo'
const SEEDED_VENUES = ['v-northgate', 'v-fable', 'v-district']

const VENUES: Array<Omit<VenueRow, 'owner_id'>> = [
  {
    id: 'v-northgate',
    slug: 'northgate-health',
    name: 'Northgate Community Health',
    kind: 'Clinic',
    address: '18 Northgate Road, Riverton',
    hours: 'Mon–Fri · 8:00–17:00',
    accent: 'teal',
  },
  {
    id: 'v-fable',
    slug: 'fable-hair',
    name: 'Fable Hair Studio',
    kind: 'Salon',
    address: '7 Lantern Lane, Riverton',
    hours: 'Tue–Sat · 9:00–18:30',
    accent: 'clay',
  },
  {
    id: 'v-district',
    slug: 'district-office',
    name: 'District Service Office',
    kind: 'Government',
    address: '1 Civic Square, Riverton',
    hours: 'Mon–Fri · 8:30–16:00',
    accent: 'indigo',
  },
]

const SERVICES: Array<
  Omit<ServiceRow, 'active'> & { active: number }
> = [
  {
    id: 's-clinic-walkin',
    venue_id: 'v-northgate',
    name: 'Walk-in clinic',
    description: 'See a nurse or GP for everyday health concerns.',
    prefix: 'W',
    avg_minutes: 14,
    active: 1,
    sort: 1,
  },
  {
    id: 's-clinic-vaccine',
    venue_id: 'v-northgate',
    name: 'Vaccinations',
    description: 'Flu shots, travel vaccines and boosters.',
    prefix: 'V',
    avg_minutes: 8,
    active: 1,
    sort: 2,
  },
  {
    id: 's-clinic-pharmacy',
    venue_id: 'v-northgate',
    name: 'Pharmacy pickup',
    description: 'Collect a prescription or ask the pharmacist.',
    prefix: 'RX',
    avg_minutes: 5,
    active: 1,
    sort: 3,
  },
  {
    id: 's-salon-cut',
    venue_id: 'v-fable',
    name: 'Cut & finish',
    description: 'A consultation, cut and blow-dry with your stylist.',
    prefix: 'H',
    avg_minutes: 35,
    active: 1,
    sort: 1,
  },
  {
    id: 's-salon-colour',
    venue_id: 'v-fable',
    name: 'Colour',
    description: 'Full colour, highlights and toning.',
    prefix: 'CO',
    avg_minutes: 75,
    active: 1,
    sort: 2,
  },
  {
    id: 's-salon-style',
    venue_id: 'v-fable',
    name: 'Styling bar',
    description: 'A quick finish for an event, meeting or night out.',
    prefix: 'ST',
    avg_minutes: 25,
    active: 1,
    sort: 3,
  },
  {
    id: 's-office-general',
    venue_id: 'v-district',
    name: 'General enquiries',
    description: 'Paperwork, directions and anything else you need.',
    prefix: 'G',
    avg_minutes: 10,
    active: 1,
    sort: 1,
  },
  {
    id: 's-office-documents',
    venue_id: 'v-district',
    name: 'Documents & ID',
    description: 'Passports, identity cards and certified copies.',
    prefix: 'D',
    avg_minutes: 20,
    active: 1,
    sort: 2,
  },
  {
    id: 's-office-permits',
    venue_id: 'v-district',
    name: 'Permits & licences',
    description: 'Building, events and business permits.',
    prefix: 'P',
    avg_minutes: 25,
    active: 1,
    sort: 3,
  },
]

const DEMO_TICKETS: Array<{
  serviceId: string
  name: string
  minutesAgo: number
  status?: 'called' | 'done'
  calledMinutesAgo?: number
  completedMinutesAgo?: number
}> = [
  // Finished visits today, so the analytics panel measures real waits and
  // service times instead of showing an empty table.
  { serviceId: 's-clinic-walkin', name: 'Marta', minutesAgo: 128, status: 'done', calledMinutesAgo: 96, completedMinutesAgo: 82 },
  { serviceId: 's-clinic-walkin', name: 'Owen', minutesAgo: 74, status: 'done', calledMinutesAgo: 44, completedMinutesAgo: 28 },
  { serviceId: 's-clinic-vaccine', name: 'Hana', minutesAgo: 58, status: 'done', calledMinutesAgo: 48, completedMinutesAgo: 40 },
  { serviceId: 's-clinic-pharmacy', name: 'Luis', minutesAgo: 36, status: 'done', calledMinutesAgo: 30, completedMinutesAgo: 24 },
  { serviceId: 's-salon-cut', name: 'Ines', minutesAgo: 150, status: 'done', calledMinutesAgo: 112, completedMinutesAgo: 74 },
  { serviceId: 's-office-documents', name: 'Ravi', minutesAgo: 52, status: 'done', calledMinutesAgo: 33, completedMinutesAgo: 15 },
  // Still in the queues.
  { serviceId: 's-clinic-walkin', name: 'Jordan', minutesAgo: 26, status: 'called', calledMinutesAgo: 2 },
  { serviceId: 's-clinic-walkin', name: 'Priya', minutesAgo: 21 },
  { serviceId: 's-clinic-walkin', name: 'Sam', minutesAgo: 9 },
  { serviceId: 's-clinic-vaccine', name: 'Nina', minutesAgo: 12 },
  { serviceId: 's-clinic-pharmacy', name: 'Mateo', minutesAgo: 4 },
  { serviceId: 's-salon-cut', name: 'Alex', minutesAgo: 41, status: 'called', calledMinutesAgo: 3 },
  { serviceId: 's-salon-cut', name: 'Rae', minutesAgo: 18 },
  { serviceId: 's-salon-colour', name: 'Toni', minutesAgo: 22 },
  { serviceId: 's-office-general', name: 'Chris', minutesAgo: 16 },
  { serviceId: 's-office-documents', name: 'Dana', minutesAgo: 7 },
]

const pad = (value: number) => String(value).padStart(3, '0')

const startOfDay = () => {
  const date = new Date()
  date.setHours(0, 0, 0, 0)
  return date.getTime()
}

/* Keyed by database so several databases (tests, or a fresh binding after a
   redeploy) each initialize once instead of sharing a module-level promise. */
const ready = new WeakMap<D1Database, Promise<void>>()

export function ensureSchema(db: D1Database): Promise<void> {
  const existing = ready.get(db)
  if (existing) return existing
  const pending = init(db).catch((error) => {
    ready.delete(db)
    throw error
  })
  ready.set(db, pending)
  return pending
}

async function init(db: D1Database) {
  const schema = SCHEMA.split(';')
    .map((statement) => statement.trim())
    .filter(Boolean)
  await db.batch(schema.map((statement) => db.prepare(statement)))

  // Priority handling arrived after the first databases were created, so a
  // table that already exists needs the column added once.
  try {
    await db
      .prepare(
        'ALTER TABLE tickets ADD COLUMN priority INTEGER NOT NULL DEFAULT 0',
      )
      .run()
  } catch {
    /* column already present */
  }
  try {
    await db.prepare('ALTER TABLE venues ADD COLUMN owner_id TEXT').run()
  } catch {
    /* column already present */
  }
  // The attempt table was renamed to cover sign-up too; the old rows are
  // short-lived by design, so dropping the previous table loses nothing.
  await db.prepare('DROP TABLE IF EXISTS signin_attempts').run()

  const statements: D1PreparedStatement[] = []
  for (const venue of VENUES) {
    statements.push(
      db
        .prepare(
          `INSERT OR IGNORE INTO venues (id, slug, name, kind, address, hours, accent)
           VALUES (?, ?, ?, ?, ?, ?, ?)`,
        )
        .bind(
          venue.id,
          venue.slug,
          venue.name,
          venue.kind,
          venue.address,
          venue.hours,
          venue.accent,
        ),
    )
  }
  for (const service of SERVICES) {
    statements.push(
      db
        .prepare(
          `INSERT OR IGNORE INTO services
             (id, venue_id, name, description, prefix, avg_minutes, active, sort)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .bind(
          service.id,
          service.venue_id,
          service.name,
          service.description,
          service.prefix,
          service.avg_minutes,
          service.active,
          service.sort,
        ),
    )
  }
  await db.batch(statements)

  const accounts = await db
    .prepare('SELECT COUNT(*) AS count FROM users')
    .first<{ count: number }>()
  if (!accounts?.count) {
    const { hash, salt } = await hashPassword(DEMO_PASSWORD)
    await db
      .prepare(
        `INSERT INTO users (id, email, name, password_hash, password_salt, created_at)
         VALUES (?, ?, ?, ?, ?, ?)`,
      )
      .bind('u-demo-staff', DEMO_EMAIL, 'Demo staff', hash, salt, Date.now())
      .run()
    await db
      .prepare(
        `UPDATE venues SET owner_id = 'u-demo-staff'
         WHERE owner_id IS NULL AND id IN (${SEEDED_VENUES.map(() => '?').join(', ')})`,
      )
      .bind(...SEEDED_VENUES)
      .run()
  }

  const existing = await db
    .prepare('SELECT COUNT(*) AS count FROM tickets')
    .first<{ count: number }>()
  if (existing && existing.count > 0) return

  const now = Date.now()
  const seats = new Map<string, number>()
  const demo: D1PreparedStatement[] = []
  for (const entry of DEMO_TICKETS) {
    const service = SERVICES.find((item) => item.id === entry.serviceId)
    if (!service) continue
    const number = (seats.get(service.id) ?? 0) + 1
    seats.set(service.id, number)
    demo.push(
      db
        .prepare(
          `INSERT OR IGNORE INTO tickets
             (id, code, venue_id, service_id, number, name, status, created_at, called_at, completed_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .bind(
          `t-demo-${service.id}-${number}`,
          `${service.prefix}-${pad(number)}`,
          service.venue_id,
          service.id,
          number,
          entry.name,
          entry.status ?? 'waiting',
          now - entry.minutesAgo * 60_000,
          entry.status
            ? now - (entry.calledMinutesAgo ?? 2) * 60_000
            : null,
          entry.status === 'done'
            ? now - (entry.completedMinutesAgo ?? 1) * 60_000
            : null,
        ),
    )
  }
  if (demo.length) await db.batch(demo)
}

const toSummary = (
  ticket: TicketRow,
  service: ServiceRow,
  current: TicketRow | undefined,
  now: number,
  index: number,
  showName: boolean,
): TicketSummary => ({
  id: ticket.id,
  code: ticket.code,
  name: showName ? ticket.name : null,
  createdAt: ticket.created_at,
  calledAt: ticket.called_at,
  waitingMinutes: Math.max(0, Math.round((now - ticket.created_at) / 60_000)),
  etaMinutes: Math.round(
    (index + (current ? 1 : 0)) * service.avg_minutes,
  ),
  priority: ticket.priority === 1,
})

export async function listVenues(db: D1Database): Promise<VenueSummary[]> {
  const venues = await db
    .prepare('SELECT * FROM venues ORDER BY name')
    .all<VenueRow>()
  const services = await db
    .prepare('SELECT * FROM services ORDER BY sort, name')
    .all<ServiceRow>()
  const live = await db
    .prepare(
      `SELECT * FROM tickets WHERE status IN ('waiting', 'called')
       ORDER BY priority DESC, created_at, id`,
    )
    .all<TicketRow>()

  return venues.results.map((venue) => {
    const venueServices = services.results.filter(
      (service) => service.venue_id === venue.id,
    )
    const venueTickets = live.results.filter(
      (ticket) => ticket.venue_id === venue.id,
    )
    const summaries = venueServices.map((service) => {
      const waiting = venueTickets.filter(
        (ticket) =>
          ticket.service_id === service.id && ticket.status === 'waiting',
      ).length
      const called = venueTickets.some(
        (ticket) =>
          ticket.service_id === service.id && ticket.status === 'called',
      )
      return {
        id: service.id,
        name: service.name,
        waiting,
        estimatedWaitMinutes: (waiting + (called ? 1 : 0)) * service.avg_minutes,
        active: service.active === 1,
      }
    })
    const waiting = summaries.reduce((total, item) => total + item.waiting, 0)
    const open = summaries.filter((item) => item.active && item.waiting > 0)
    return {
      slug: venue.slug,
      name: venue.name,
      kind: venue.kind,
      address: venue.address,
      hours: venue.hours,
      accent: venue.accent,
      waiting,
      bestWaitMinutes: open.length
        ? Math.min(...open.map((item) => item.estimatedWaitMinutes))
        : 0,
      services: summaries,
    }
  })
}

/* Customer names are personal data: the public venue/board views get codes
   only, while the owning staff account gets names for its console. */
export async function getVenueState(
  db: D1Database,
  slug: string,
  showNames = false,
): Promise<VenueState | null> {
  const venue = await db
    .prepare('SELECT * FROM venues WHERE slug = ?')
    .bind(slug)
    .first<VenueRow>()
  if (!venue) return null

  const services = await db
    .prepare('SELECT * FROM services WHERE venue_id = ? ORDER BY sort, name')
    .bind(venue.id)
    .all<ServiceRow>()
  const live = await db
    .prepare(
      `SELECT * FROM tickets WHERE venue_id = ? AND status IN ('waiting', 'called')
       ORDER BY priority DESC, created_at, id`,
    )
    .bind(venue.id)
    .all<TicketRow>()
  // Analytics come from finished tickets: wait is created → called, service is
  // called → done. Estimates never feed these numbers.
  const measured = await db
    .prepare(
      `SELECT service_id,
              COUNT(*) AS served,
              AVG(called_at - created_at) AS wait_ms,
              AVG(completed_at - called_at) AS service_ms
       FROM tickets
       WHERE venue_id = ? AND status = 'done' AND completed_at >= ?
         AND called_at IS NOT NULL
       GROUP BY service_id`,
    )
    .bind(venue.id, startOfDay())
    .all<{
      service_id: string
      served: number
      wait_ms: number | null
      service_ms: number | null
    }>()
  const totals = await db
    .prepare(
      `SELECT COUNT(*) AS served,
              AVG(called_at - created_at) AS wait_ms,
              AVG(completed_at - called_at) AS service_ms
       FROM tickets
       WHERE venue_id = ? AND status = 'done' AND completed_at >= ?
         AND called_at IS NOT NULL`,
    )
    .bind(venue.id, startOfDay())
    .first<{ served: number; wait_ms: number | null; service_ms: number | null }>()

  const now = Date.now()
  const measuredMap = new Map(
    measured.results.map((row) => [row.service_id, row]),
  )
  const toMinutes = (ms: number | null | undefined) =>
    ms === null || ms === undefined ? null : Math.max(0, Math.round(ms / 60_000))

  const serviceStates: ServiceState[] = services.results.map((service) => {
    const tickets = live.results.filter(
      (ticket) => ticket.service_id === service.id,
    )
    const called = tickets
      .filter((ticket) => ticket.status === 'called')
      .sort((a, b) => (b.called_at ?? 0) - (a.called_at ?? 0))[0]
    const waiting = tickets.filter((ticket) => ticket.status === 'waiting')
    return {
      id: service.id,
      name: service.name,
      description: service.description,
      prefix: service.prefix,
      avgMinutes: service.avg_minutes,
      active: service.active === 1,
      current: called
        ? toSummary(called, service, undefined, now, 0, showNames)
        : null,
      waiting: waiting.map((ticket, index) =>
        toSummary(ticket, service, called, now, index, showNames),
      ),
      servedToday: measuredMap.get(service.id)?.served ?? 0,
      estimatedWaitMinutes:
        (waiting.length + (called ? 1 : 0)) * service.avg_minutes,
      avgWaitMinutes: toMinutes(measuredMap.get(service.id)?.wait_ms),
      avgServiceMinutes: toMinutes(measuredMap.get(service.id)?.service_ms),
    }
  })

  const waitingTickets = live.results.filter(
    (ticket) => ticket.status === 'waiting',
  )
  const openServices = serviceStates.filter((service) => service.active)
  return {
    venue: {
      slug: venue.slug,
      name: venue.name,
      kind: venue.kind,
      address: venue.address,
      hours: venue.hours,
      accent: venue.accent,
    },
    updatedAt: now,
    services: serviceStates,
    stats: {
      waiting: waitingTickets.length,
      servedToday: totals?.served ?? 0,
      avgWaitMinutes: openServices.length
        ? Math.round(
            openServices.reduce(
              (total, service) => total + service.estimatedWaitMinutes,
              0,
            ) / openServices.length,
          )
        : 0,
      longestWaitMinutes: waitingTickets.length
        ? Math.max(
            ...waitingTickets.map((ticket) =>
              Math.round((now - ticket.created_at) / 60_000),
            ),
          )
        : 0,
      priorityWaiting: waitingTickets.filter((ticket) => ticket.priority === 1)
        .length,
      avgWaitToday: toMinutes(totals?.wait_ms),
      avgServiceToday: toMinutes(totals?.service_ms),
    },
  }
}

const joinedSelect = `
  SELECT t.*, s.name AS service_name, s.prefix, s.avg_minutes,
         v.slug AS venue_slug, v.name AS venue_name, v.kind AS venue_kind,
         v.address AS venue_address, v.hours AS venue_hours
  FROM tickets t
  JOIN services s ON s.id = t.service_id
  JOIN venues v ON v.id = t.venue_id
`

function toTicketView(
  row: JoinedTicket,
  position: number | null,
  waitingAhead: number | null,
  etaMinutes: number | null,
): TicketView {
  return {
    id: row.id,
    code: row.code,
    status: row.status,
    name: row.name,
    number: row.number,
    createdAt: row.created_at,
    calledAt: row.called_at,
    completedAt: row.completed_at,
    position,
    waitingAhead,
    etaMinutes,
    priority: row.priority === 1,
    service: {
      id: row.service_id,
      name: row.service_name,
      prefix: row.prefix,
      avgMinutes: row.avg_minutes,
    },
    venue: {
      slug: row.venue_slug,
      name: row.venue_name,
      kind: row.venue_kind,
      address: row.venue_address,
      hours: row.venue_hours,
    },
  }
}

async function detail(db: D1Database, code: string): Promise<TicketView | null> {
  const row = await db
    .prepare(`${joinedSelect} WHERE t.code = ?`)
    .bind(code)
    .first<JoinedTicket>()
  if (!row) return null

  let position: number | null = null
  let waitingAhead: number | null = null
  let etaMinutes: number | null = null

  if (row.status === 'waiting' || row.status === 'called') {
    const ahead = await db
      .prepare(
        `SELECT COUNT(*) AS count FROM tickets
         WHERE service_id = ? AND status = 'waiting'
           AND (priority > ?
             OR (priority = ? AND (created_at < ? OR (created_at = ? AND id < ?))))`,
      )
      .bind(
        row.service_id,
        row.priority,
        row.priority,
        row.created_at,
        row.created_at,
        row.id,
      )
      .first<{ count: number }>()
    const called = await db
      .prepare(
        `SELECT COUNT(*) AS count FROM tickets
         WHERE service_id = ? AND status = 'called'`,
      )
      .bind(row.service_id)
      .first<{ count: number }>()
    const aheadCount = ahead?.count ?? 0
    if (row.status === 'waiting') {
      waitingAhead = aheadCount
      position = aheadCount + 1
      etaMinutes = Math.round(
        (aheadCount + (called && called.count > 0 ? 1 : 0)) * row.avg_minutes,
      )
    } else {
      waitingAhead = 0
      position = 0
      etaMinutes = 0
    }
  }
  return toTicketView(row, position, waitingAhead, etaMinutes)
}

export function getTicket(
  db: D1Database,
  code: string,
): Promise<TicketView | null> {
  return detail(db, code.toUpperCase())
}

export async function joinQueue(
  db: D1Database,
  slug: string,
  serviceId: string,
  name?: string,
  priority = false,
): Promise<TicketView | null> {
  const service = await db
    .prepare(
      `SELECT s.*, v.slug FROM services s
       JOIN venues v ON v.id = s.venue_id
       WHERE s.id = ? AND v.slug = ?`,
    )
    .bind(serviceId, slug)
    .first<ServiceRow & { slug: string }>()
  if (!service) return null
  if (service.active !== 1) return null

  const last = await db
    .prepare('SELECT COALESCE(MAX(number), 0) AS number FROM tickets WHERE service_id = ?')
    .bind(service.id)
    .first<{ number: number }>()
  const number = (last?.number ?? 0) + 1
  const code = `${service.prefix}-${pad(number)}`
  const id = crypto.randomUUID()
  await db
    .prepare(
      `INSERT INTO tickets
         (id, code, venue_id, service_id, number, name, status, priority, created_at)
       VALUES (?, ?, ?, ?, ?, ?, 'waiting', ?, ?)`,
    )
    .bind(
      id,
      code,
      service.venue_id,
      service.id,
      number,
      name?.trim() ? name.trim() : null,
      priority ? 1 : 0,
      Date.now(),
    )
    .run()
  return detail(db, code)
}

export async function callNext(
  db: D1Database,
  serviceId: string,
): Promise<{ called: TicketView | null; venueSlug: string } | null> {
  const service = await db
    .prepare('SELECT * FROM services WHERE id = ?')
    .bind(serviceId)
    .first<ServiceRow>()
  if (!service) return null
  const venue = await db
    .prepare('SELECT slug FROM venues WHERE id = ?')
    .bind(service.venue_id)
    .first<{ slug: string }>()
  if (!venue) return null

  const now = Date.now()
  const next = await db
    .prepare(
      `SELECT * FROM tickets
       WHERE service_id = ? AND status = 'waiting'
       ORDER BY priority DESC, created_at, id LIMIT 1`,
    )
    .bind(serviceId)
    .first<TicketRow>()

  await db
    .prepare(
      `UPDATE tickets SET status = 'done', completed_at = ?
       WHERE service_id = ? AND status = 'called'`,
    )
    .bind(now, serviceId)
    .run()

  if (!next) return { called: null, venueSlug: venue.slug }
  await db
    .prepare(
      `UPDATE tickets SET status = 'called', called_at = ? WHERE id = ?`,
    )
    .bind(now, next.id)
    .run()
  const called = await detail(db, next.code)
  return { called, venueSlug: venue.slug }
}

export async function callTicket(
  db: D1Database,
  ticketId: string,
): Promise<{ called: TicketView | null; venueSlug: string } | null> {
  const ticket = await db
    .prepare('SELECT * FROM tickets WHERE id = ?')
    .bind(ticketId)
    .first<TicketRow>()
  if (!ticket) return null
  const venue = await db
    .prepare('SELECT slug FROM venues WHERE id = ?')
    .bind(ticket.venue_id)
    .first<{ slug: string }>()
  if (!venue) return null

  const now = Date.now()
  await db
    .prepare(
      `UPDATE tickets SET status = 'done', completed_at = ?
       WHERE service_id = ? AND status = 'called'`,
    )
    .bind(now, ticket.service_id)
    .run()
  await db
    .prepare(
      `UPDATE tickets SET status = 'called', called_at = ? WHERE id = ?`,
    )
    .bind(now, ticket.id)
    .run()
  return { called: await detail(db, ticket.code), venueSlug: venue.slug }
}

export async function setTicketStatus(
  db: D1Database,
  ticketId: string,
  status: 'done' | 'skipped' | 'cancelled',
): Promise<boolean> {
  const ticket = await db
    .prepare('SELECT status FROM tickets WHERE id = ?')
    .bind(ticketId)
    .first<{ status: string }>()
  if (!ticket) return false
  await db
    .prepare('UPDATE tickets SET status = ?, completed_at = ? WHERE id = ?')
    .bind(status, Date.now(), ticketId)
    .run()
  return true
}

/* Priority tickets are called first; within a priority band the queue stays
   first-come, first-served. */
export async function setPriority(
  db: D1Database,
  ticketId: string,
  priority: boolean,
): Promise<boolean> {
  const ticket = await db
    .prepare('SELECT id FROM tickets WHERE id = ?')
    .bind(ticketId)
    .first<{ id: string }>()
  if (!ticket) return false
  await db
    .prepare('UPDATE tickets SET priority = ? WHERE id = ?')
    .bind(priority ? 1 : 0, ticketId)
    .run()
  return true
}

export async function updateService(
  db: D1Database,
  serviceId: string,
  patch: { avgMinutes?: number; active?: boolean },
): Promise<boolean> {
  const service = await db
    .prepare('SELECT id FROM services WHERE id = ?')
    .bind(serviceId)
    .first<{ id: string }>()
  if (!service) return false
  if (patch.avgMinutes !== undefined) {
    await db
      .prepare('UPDATE services SET avg_minutes = ? WHERE id = ?')
      .bind(patch.avgMinutes, serviceId)
      .run()
  }
  if (patch.active !== undefined) {
    await db
      .prepare('UPDATE services SET active = ? WHERE id = ?')
      .bind(patch.active ? 1 : 0, serviceId)
      .run()
  }
  return true
}

/* Two-letter ticket prefix, kept unique across every venue so a code is never
   ambiguous when read out loud. */
async function nextPrefix(db: D1Database, name: string): Promise<string> {
  const used = await db
    .prepare('SELECT prefix FROM services')
    .all<{ prefix: string }>()
  const taken = new Set(used.results.map((row) => row.prefix))
  const letters = name.toUpperCase().replace(/[^A-Z]/g, '') || 'Q'
  let prefix = letters.slice(0, 2)
  let counter = 2
  while (taken.has(prefix)) {
    prefix = `${letters.slice(0, 1)}${counter}`
    counter += 1
  }
  return prefix
}

async function uniqueSlug(db: D1Database, name: string): Promise<string> {
  const base =
    name
      .toLowerCase()
      .normalize('NFKD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 40) || 'venue'
  let slug = base
  let suffix = 1
  while (
    await db
      .prepare('SELECT 1 AS hit FROM venues WHERE slug = ?')
      .bind(slug)
      .first<{ hit: number }>()
  ) {
    suffix += 1
    slug = `${base}-${suffix}`
  }
  return slug
}

const ACCENTS: Record<VenueRow['kind'], string> = {
  Clinic: 'teal',
  Salon: 'clay',
  Government: 'indigo',
  Other: 'green',
}

/* Business registration: a location plus the first queue people can join. */
export async function createVenue(
  db: D1Database,
  input: {
    name: string
    kind: VenueRow['kind']
    address: string
    hours: string
    serviceName: string
    avgMinutes: number
    description?: string
  },
  ownerId: string,
): Promise<string> {
  const slug = await uniqueSlug(db, input.name)
  const id = crypto.randomUUID()
  await db
    .prepare(
      `INSERT INTO venues (id, slug, name, kind, address, hours, accent, owner_id)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .bind(
      id,
      slug,
      input.name,
      input.kind,
      input.address,
      input.hours,
      ACCENTS[input.kind],
      ownerId,
    )
    .run()

  await db
    .prepare(
      `INSERT INTO services
         (id, venue_id, name, description, prefix, avg_minutes, active, sort)
       VALUES (?, ?, ?, ?, ?, ?, 1, 1)`,
    )
    .bind(
      crypto.randomUUID(),
      id,
      input.serviceName,
      input.description?.trim() || 'Walk-ins welcome.',
      await nextPrefix(db, input.serviceName),
      input.avgMinutes,
    )
    .run()
  return slug
}

export async function createService(
  db: D1Database,
  slug: string,
  input: { name: string; description?: string; avgMinutes: number },
): Promise<boolean> {
  const venue = await db
    .prepare('SELECT id FROM venues WHERE slug = ?')
    .bind(slug)
    .first<{ id: string }>()
  if (!venue) return false

  const prefix = await nextPrefix(db, input.name)
  const sort = await db
    .prepare('SELECT COALESCE(MAX(sort), 0) + 1 AS next FROM services WHERE venue_id = ?')
    .bind(venue.id)
    .first<{ next: number }>()

  await db
    .prepare(
      `INSERT INTO services
         (id, venue_id, name, description, prefix, avg_minutes, active, sort)
       VALUES (?, ?, ?, ?, ?, ?, 1, ?)`,
    )
    .bind(
      crypto.randomUUID(),
      venue.id,
      input.name,
      input.description?.trim() || 'Walk-ins welcome.',
      prefix,
      input.avgMinutes,
      sort?.next ?? 1,
    )
    .run()
  return true
}

/* Staff accounts and sessions */

const SESSION_DAYS = 30

export async function createUser(
  db: D1Database,
  input: { name: string; email: string; password: string },
): Promise<SessionUser | null> {
  const email = input.email.trim().toLowerCase()
  const name = input.name.trim()
  const { hash, salt } = await hashPassword(input.password)
  const id = crypto.randomUUID()
  try {
    await db
      .prepare(
        `INSERT INTO users (id, email, name, password_hash, password_salt, created_at)
         VALUES (?, ?, ?, ?, ?, ?)`,
      )
      .bind(id, email, name, hash, salt, Date.now())
      .run()
  } catch {
    /* unique email constraint */
    return null
  }
  return { id, name, email }
}

export async function credentialsFor(
  db: D1Database,
  email: string,
): Promise<{ user: SessionUser; hash: string; salt: string } | null> {
  const row = await db
    .prepare(
      'SELECT id, name, email, password_hash, password_salt FROM users WHERE email = ?',
    )
    .bind(email.trim().toLowerCase())
    .first<{
      id: string
      name: string
      email: string
      password_hash: string
      password_salt: string
    }>()
  if (!row) return null
  return {
    user: { id: row.id, name: row.name, email: row.email },
    hash: row.password_hash,
    salt: row.password_salt,
  }
}

export async function startSession(
  db: D1Database,
  userId: string,
): Promise<string> {
  const token = randomToken()
  const now = Date.now()
  await db
    .prepare(
      'INSERT INTO sessions (token_hash, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)',
    )
    .bind(
      await sha256(token),
      userId,
      now,
      now + SESSION_DAYS * 24 * 60 * 60_000,
    )
    .run()
  return token
}

export async function endSession(
  db: D1Database,
  token: string,
): Promise<void> {
  await db
    .prepare('DELETE FROM sessions WHERE token_hash = ?')
    .bind(await sha256(token))
    .run()
}

export async function userForSession(
  db: D1Database,
  token: string,
): Promise<SessionUser | null> {
  const row = await db
    .prepare(
      `SELECT u.id, u.name, u.email FROM sessions s
       JOIN users u ON u.id = s.user_id
       WHERE s.token_hash = ? AND s.expires_at > ?`,
    )
    .bind(await sha256(token), Date.now())
    .first<SessionUser>()
  return row ?? null
}

/* Auth throttling, stored in D1 so limits survive restarts and isolates.
   Sign-in is tight per email so a shared office NAT (or local development,
   where every request looks loopback) is not locked out by a few bad
   passwords. Sign-up is tighter per IP because every success creates a row.
   Expired keys are pruned per scope whenever an attempt is recorded. */
type AttemptScope = 'signin' | 'signup'

const ATTEMPT_POLICIES: Record<
  AttemptScope,
  { windowMs: number; emailLimit: number; ipLimit: number }
> = {
  signin: { windowMs: 15 * 60_000, emailLimit: 5, ipLimit: 20 },
  signup: { windowMs: 60 * 60_000, emailLimit: 3, ipLimit: 5 },
}

const attemptKeys = (scope: AttemptScope, email: string, ip: string) => [
  `${scope}:email:${email.trim().toLowerCase()}`,
  `${scope}:ip:${ip}`,
]

export async function retryAfter(
  db: D1Database,
  scope: AttemptScope,
  email: string,
  ip: string,
): Promise<number> {
  const policy = ATTEMPT_POLICIES[scope]
  const [emailKey, ipKey] = attemptKeys(scope, email, ip)
  const rows = await db
    .prepare(
      'SELECT key, count, first_at FROM auth_attempts WHERE key IN (?, ?)',
    )
    .bind(emailKey, ipKey)
    .all<{ key: string; count: number; first_at: number }>()
  const now = Date.now()
  let retry = 0
  for (const row of rows.results) {
    const limit = row.key === ipKey ? policy.ipLimit : policy.emailLimit
    if (row.count >= limit && row.first_at + policy.windowMs > now)
      retry = Math.max(
        retry,
        Math.ceil((row.first_at + policy.windowMs - now) / 1000),
      )
  }
  return retry
}

/* Expired keys can never block anything again, so drop them instead of letting
   the table grow with every address that ever guessed or signed up. */
export async function pruneAttempts(
  db: D1Database,
  scope: AttemptScope,
  before: number,
): Promise<void> {
  await db
    .prepare('DELETE FROM auth_attempts WHERE key LIKE ? AND last_at < ?')
    .bind(`${scope}:%`, before)
    .run()
}

export async function recordAttempt(
  db: D1Database,
  scope: AttemptScope,
  email: string,
  ip: string,
): Promise<void> {
  const policy = ATTEMPT_POLICIES[scope]
  const now = Date.now()
  const cutoff = now - policy.windowMs
  await pruneAttempts(db, scope, cutoff)
  for (const key of attemptKeys(scope, email, ip)) {
    await db
      .prepare(
        `INSERT INTO auth_attempts (key, count, first_at, last_at)
         VALUES (?, 1, ?, ?)
         ON CONFLICT(key) DO UPDATE SET
           count = CASE WHEN first_at <= ? THEN 1 ELSE count + 1 END,
           first_at = CASE WHEN first_at <= ? THEN ? ELSE first_at END,
           last_at = ?`,
      )
      .bind(key, now, now, cutoff, cutoff, now, now)
      .run()
  }
}

export async function clearAttempts(
  db: D1Database,
  scope: AttemptScope,
  email: string,
  ip: string,
): Promise<void> {
  const [emailKey, ipKey] = attemptKeys(scope, email, ip)
  await db
    .prepare('DELETE FROM auth_attempts WHERE key IN (?, ?)')
    .bind(emailKey, ipKey)
    .run()
}

export async function ownedVenues(
  db: D1Database,
  userId: string,
): Promise<Array<{ slug: string; name: string }>> {
  const rows = await db
    .prepare('SELECT slug, name FROM venues WHERE owner_id = ? ORDER BY name')
    .bind(userId)
    .all<{ slug: string; name: string }>()
  return rows.results
}

export async function ownsVenue(
  db: D1Database,
  userId: string,
  slug: string,
): Promise<boolean> {
  const row = await db
    .prepare('SELECT 1 AS hit FROM venues WHERE slug = ? AND owner_id = ?')
    .bind(slug, userId)
    .first<{ hit: number }>()
  return Boolean(row)
}

export async function ownsService(
  db: D1Database,
  userId: string,
  serviceId: string,
): Promise<boolean> {
  const row = await db
    .prepare(
      `SELECT 1 AS hit FROM services s
       JOIN venues v ON v.id = s.venue_id
       WHERE s.id = ? AND v.owner_id = ?`,
    )
    .bind(serviceId, userId)
    .first<{ hit: number }>()
  return Boolean(row)
}

export async function ownsTicket(
  db: D1Database,
  userId: string,
  ticketId: string,
): Promise<boolean> {
  const row = await db
    .prepare(
      `SELECT 1 AS hit FROM tickets t
       JOIN venues v ON v.id = t.venue_id
       WHERE t.id = ? AND v.owner_id = ?`,
    )
    .bind(ticketId, userId)
    .first<{ hit: number }>()
  return Boolean(row)
}
