export type VenueKind = 'Clinic' | 'Salon' | 'Government' | 'Other'

export interface TicketSummary {
  id: string
  code: string
  name: string | null
  createdAt: number
  calledAt: number | null
  waitingMinutes: number
  etaMinutes: number
  priority: boolean
}

export interface ServiceState {
  id: string
  name: string
  description: string
  prefix: string
  avgMinutes: number
  active: boolean
  current: TicketSummary | null
  waiting: TicketSummary[]
  servedToday: number
  estimatedWaitMinutes: number
  /* Measured from completed tickets today, not from the service estimate. */
  avgWaitMinutes: number | null
  avgServiceMinutes: number | null
}

export interface VenueState {
  venue: {
    slug: string
    name: string
    kind: VenueKind
    address: string
    hours: string
    accent: string
  }
  updatedAt: number
  services: ServiceState[]
  stats: {
    waiting: number
    servedToday: number
    avgWaitMinutes: number
    longestWaitMinutes: number
    priorityWaiting: number
    avgWaitToday: number | null
    avgServiceToday: number | null
  }
}

export interface VenueSummary {
  slug: string
  name: string
  kind: VenueKind
  address: string
  hours: string
  accent: string
  waiting: number
  bestWaitMinutes: number
  services: Array<{
    id: string
    name: string
    waiting: number
    estimatedWaitMinutes: number
    active: boolean
  }>
}

export interface TicketView {
  id: string
  code: string
  status: 'waiting' | 'called' | 'done' | 'skipped' | 'cancelled'
  name: string | null
  number: number
  createdAt: number
  calledAt: number | null
  completedAt: number | null
  position: number | null
  waitingAhead: number | null
  etaMinutes: number | null
  priority: boolean
  service: { id: string; name: string; prefix: string; avgMinutes: number }
  venue: {
    slug: string
    name: string
    kind: VenueKind
    address: string
    hours: string
  }
}

export interface SessionUser {
  id: string
  name: string
  email: string
}

export interface SessionState {
  user: SessionUser | null
  venues: Array<{ slug: string; name: string }>
}

export interface ApiError {
  error: { code: string; message: string }
}
