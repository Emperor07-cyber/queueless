import type {
  ApiError,
  SessionState,
  SessionUser,
  TicketView,
  VenueState,
  VenueSummary,
} from '../shared'

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(path, {
    ...init,
    headers: init?.body
      ? { 'Content-Type': 'application/json', ...init.headers }
      : init?.headers,
  })
  const data = (await response.json().catch(() => null)) as
    | T
    | ApiError
    | null
  if (!response.ok) {
    const message =
      (data as ApiError | null)?.error?.message ??
      'Something went wrong. Please try again.'
    throw new Error(message)
  }
  return data as T
}

export const api = {
  session: () => request<SessionState>('/api/session'),
  signIn: (email: string, password: string) =>
    request<{ user: SessionUser }>('/api/auth/signin', {
      method: 'POST',
      body: JSON.stringify({ email, password }),
    }),
  signUp: (name: string, email: string, password: string) =>
    request<{ user: SessionUser }>('/api/auth/signup', {
      method: 'POST',
      body: JSON.stringify({ name, email, password }),
    }),
  signOut: () =>
    request<{ ok: boolean }>('/api/auth/signout', { method: 'POST' }),
  venues: () =>
    request<{ venues: VenueSummary[] }>('/api/venues').then((r) => r.venues),
  venue: (slug: string) =>
    request<VenueState>(`/api/venues/${encodeURIComponent(slug)}`),
  ticket: (code: string) =>
    request<{ ticket: TicketView }>(
      `/api/tickets/${encodeURIComponent(code.toUpperCase())}`,
    ).then((r) => r.ticket),
  join: (
    slug: string,
    serviceId: string,
    name?: string,
    priority = false,
  ) =>
    request<{ ticket: TicketView }>(
      `/api/venues/${encodeURIComponent(slug)}/tickets`,
      {
        method: 'POST',
        body: JSON.stringify({
          serviceId,
          name: name?.trim() || undefined,
          priority: priority || undefined,
        }),
      },
    ).then((r) => r.ticket),
  registerVenue: (input: {
    name: string
    kind: string
    address: string
    hours: string
    serviceName: string
    avgMinutes: number
    description?: string
  }) =>
    request<{ slug: string }>('/api/venues', {
      method: 'POST',
      body: JSON.stringify(input),
    }),
  setPriority: (ticketId: string, priority: boolean) =>
    request<{ ok: boolean }>(
      `/api/tickets/${encodeURIComponent(ticketId)}/priority`,
      { method: 'POST', body: JSON.stringify({ priority }) },
    ),
  next: (serviceId: string) =>
    request<{ called: TicketView | null }>(
      `/api/services/${encodeURIComponent(serviceId)}/next`,
      { method: 'POST' },
    ),
  call: (ticketId: string) =>
    request<{ called: TicketView | null }>(
      `/api/tickets/${encodeURIComponent(ticketId)}/call`,
      { method: 'POST' },
    ),
  setStatus: (ticketId: string, status: 'done' | 'skipped' | 'cancelled') =>
    request<{ ok: boolean }>(
      `/api/tickets/${encodeURIComponent(ticketId)}/status`,
      { method: 'POST', body: JSON.stringify({ status }) },
    ),
  patchService: (
    serviceId: string,
    patch: { avgMinutes?: number; active?: boolean },
  ) =>
    request<{ ok: boolean }>(`/api/services/${encodeURIComponent(serviceId)}`, {
      method: 'PATCH',
      body: JSON.stringify(patch),
    }),
  addService: (
    slug: string,
    input: { name: string; description?: string; avgMinutes: number },
  ) =>
    request<VenueState>(
      `/api/venues/${encodeURIComponent(slug)}/services`,
      { method: 'POST', body: JSON.stringify(input) },
    ),
}
