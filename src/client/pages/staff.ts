import { api } from '../api'
import type { ServiceState, VenueState } from '../../shared'
import { agoLabel, escapeHtml, page } from '../ui'

function serviceCard(service: ServiceState): string {
  const waiting = service.waiting
  const current = service.current
  return `<section class="queue-card ${service.active ? '' : 'is-paused'}" data-card="${escapeHtml(service.id)}">
    <header class="queue-card-head">
      <div>
        <h2>${escapeHtml(service.name)} <span class="prefix-badge">${escapeHtml(service.prefix)}</span></h2>
        <p>${waiting.length} waiting · average ${service.avgMinutes} min · ${service.servedToday} served today</p>
      </div>
      <label class="switch">
        <input type="checkbox" data-active="${escapeHtml(service.id)}" ${service.active ? 'checked' : ''} />
        <span class="switch-track" aria-hidden="true"><i></i></span>
        <span class="switch-label">${service.active ? 'Open' : 'Paused'}</span>
      </label>
    </header>

    <div class="now-serving">
      <div class="now-head">
        <span>Now serving</span>
        ${current ? `<em>called ${escapeHtml(agoLabel(current.calledAt ?? Date.now()))} ago</em>` : ''}
      </div>
      <div class="now-code ${current ? '' : 'empty'}">${current ? escapeHtml(current.code) : '—'}</div>
      <div class="now-who">${
        current
          ? `${escapeHtml(current.name ?? 'Walk-in')} · waited ${current.waitingMinutes} min`
          : 'No one at the desk'
      }</div>
      ${current?.priority ? '<div class="now-priority">Priority visit</div>' : ''}
      ${
        current
          ? `<div class="now-actions">
              <button class="btn btn-light" data-action="done" data-ticket="${escapeHtml(current.id)}">Done</button>
              <button class="btn btn-outline-light" data-action="skip" data-ticket="${escapeHtml(current.id)}">No-show</button>
            </div>`
          : ''
      }
    </div>

    <div class="queue-list">
      <div class="queue-list-head"><span>Waiting</span><span>${waiting.length}</span></div>
      ${
        waiting.length
          ? waiting
              .map(
                (ticket, index) => `<div class="queue-row ${ticket.priority ? 'is-priority' : ''}">
                  <span class="queue-code mono">${escapeHtml(ticket.code)}${ticket.priority ? '<i class="prio-mark" title="Priority">!</i>' : ''}</span>
                  <span class="queue-who">${escapeHtml(ticket.name ?? 'Walk-in')}<em>${ticket.waitingMinutes} min · #${index + 1}</em></span>
                  <button class="prio-toggle ${ticket.priority ? 'is-on' : ''}" data-action="priority" data-ticket="${escapeHtml(ticket.id)}" data-priority="${ticket.priority ? '0' : '1'}" aria-pressed="${ticket.priority}" aria-label="${ticket.priority ? 'Remove priority' : 'Mark as priority'}" title="${ticket.priority ? 'Remove priority' : 'Mark as priority'}">!</button>
                  <button class="btn-mini" data-action="call" data-ticket="${escapeHtml(ticket.id)}">Call</button>
                </div>`,
              )
              .join('')
          : '<p class="queue-empty">Queue is clear.</p>'
      }
    </div>

    <div class="queue-foot">
      <label>Avg. minutes
        <input type="number" min="1" max="240" value="${service.avgMinutes}" data-avg="${escapeHtml(service.id)}" />
      </label>
      <button class="btn btn-primary" data-action="next" data-service="${escapeHtml(service.id)}" ${service.active ? '' : 'disabled'}>
        Call next <span aria-hidden="true">→</span>
      </button>
    </div>
  </section>`
}

function analyticsRow(service: ServiceState): string {
  const minutes = (value: number | null) =>
    value === null ? '—' : `${value} min`
  return `<div class="analytics-row" role="row">
    <span class="analytics-name" role="cell">${escapeHtml(service.name)} <b class="mono">${escapeHtml(service.prefix)}</b></span>
    <span role="cell">${service.waiting.length}</span>
    <span role="cell">${service.servedToday}</span>
    <span role="cell">${minutes(service.avgWaitMinutes)}</span>
    <span role="cell">${minutes(service.avgServiceMinutes)}</span>
  </div>`
}

function consoleMarkup(state: VenueState): string {
  const { venue, stats } = state
  return `<div class="wrap staff-page">
    <a class="back-link" href="/q/${escapeHtml(venue.slug)}">← ${escapeHtml(venue.name)}</a>
    <div class="staff-head">
      <div>
        <span class="kind-pill accent-${escapeHtml(venue.accent)}">${escapeHtml(venue.kind)} · staff console</span>
        <h1>${escapeHtml(venue.name)}</h1>
        <p class="venue-meta">${escapeHtml(venue.address)} <span class="sep">·</span> ${escapeHtml(venue.hours)}</p>
      </div>
      <a class="btn btn-ghost" href="/board/${escapeHtml(venue.slug)}" target="_blank" rel="noreferrer">Open live board ↗</a>
    </div>

    <div class="stat-strip">
      <div class="stat"><span>Waiting now</span><strong>${stats.waiting}</strong></div>
      <div class="stat"><span>Served today</span><strong>${stats.servedToday}</strong></div>
      <div class="stat"><span>Avg wait today</span><strong>${stats.avgWaitToday === null ? '—' : `${stats.avgWaitToday} min`}</strong></div>
      <div class="stat"><span>Avg service today</span><strong>${stats.avgServiceToday === null ? '—' : `${stats.avgServiceToday} min`}</strong></div>
    </div>
    ${stats.priorityWaiting ? `<p class="priority-note"><b>${stats.priorityWaiting}</b> priority ${stats.priorityWaiting === 1 ? 'visit' : 'visits'} in the queue — called before standard tickets.</p>` : ''}

    <p id="staff-flash" class="staff-flash" role="status" hidden></p>

    <div class="queue-grid">
      ${state.services.map(serviceCard).join('')}
    </div>

    <section class="analytics">
      <div class="analytics-head">
        <div>
          <span class="eyebrow">Queue analytics</span>
          <h2>Today’s numbers</h2>
        </div>
        <p>Measured from tickets finished today: wait is joined → called, service is called → done.</p>
      </div>
      <div class="analytics-table" role="table" aria-label="Queue analytics for today">
        <div class="analytics-row is-head" role="row">
          <span role="columnheader">Queue</span>
          <span role="columnheader">Waiting</span>
          <span role="columnheader">Served</span>
          <span role="columnheader">Avg wait</span>
          <span role="columnheader">Avg service</span>
        </div>
        ${state.services.map(analyticsRow).join('')}
      </div>
    </section>

    <details class="add-queue">
      <summary>Add a queue</summary>
      <form id="add-service" class="add-form">
        <label>Queue name<input name="name" required maxlength="60" placeholder="e.g. Blood tests" /></label>
        <label>Average minutes<input name="avgMinutes" type="number" min="1" max="240" value="15" required /></label>
        <label class="wide">Description<input name="description" maxlength="160" placeholder="What this queue is for" /></label>
        <button class="btn btn-dark" type="submit">Add queue</button>
      </form>
    </details>

    <p class="demo-note">Demo console · no sign-in. Add accounts and venue scoping before using real customer details.</p>
  </div>`
}

function signInGate(slug: string, name: string): string {
  return `<div class="wrap auth-gate">
    <span class="eyebrow">Staff access</span>
    <h1>This console needs a sign-in.</h1>
    <p>Calling tickets, marking no-shows and editing queues only work for the account that manages ${escapeHtml(name)}. Visitors can still join and track a ticket without an account.</p>
    <div class="auth-actions">
      <a class="btn btn-primary" href="/signin?next=${encodeURIComponent(`/staff/${slug}`)}">Sign in <span aria-hidden="true">→</span></a>
      <a class="btn btn-ghost" href="/q/${encodeURIComponent(slug)}">View the venue page</a>
    </div>
  </div>`
}

function noAccessGate(
  name: string,
  venues: Array<{ slug: string; name: string }>,
): string {
  return `<div class="wrap auth-gate">
    <span class="eyebrow">Staff access</span>
    <h1>You don’t manage this location.</h1>
    <p>${escapeHtml(name)} belongs to another staff account. ${
      venues.length
        ? 'Open one of your own locations, or register a new one.'
        : 'Register a location to open its staff console.'
    }</p>
    ${
      venues.length
        ? `<ul class="auth-venues">${venues
            .map(
              (venue) =>
                `<li><a href="/staff/${escapeHtml(venue.slug)}">${escapeHtml(venue.name)} <span aria-hidden="true">→</span></a></li>`,
            )
            .join('')}</ul>`
        : ''
    }
    <div class="auth-actions">
      <a class="btn btn-primary" href="/register">Register a location</a>
      <a class="btn btn-ghost" href="/">Back to venues</a>
    </div>
  </div>`
}

export async function staff(root: HTMLElement, slug: string): Promise<void> {
  root.innerHTML = page('')
  const view = document.createElement('div')
  view.innerHTML =
    '<div class="wrap loading-page"><span class="spinner"></span> Loading console…</div>'
  root.querySelector('main')!.append(view)

  const session = await api
    .session()
    .catch(() => ({ user: null, venues: [] as Array<{ slug: string; name: string }> }))
  if (!session.user) {
    const publicState = await api.venue(slug).catch(() => null)
    view.innerHTML = signInGate(slug, publicState?.venue.name ?? slug)
    document.title = 'Sign in — QueueLess'
    return
  }
  if (!session.venues.some((venue) => venue.slug === slug)) {
    const publicState = await api.venue(slug).catch(() => null)
    view.innerHTML = noAccessGate(
      publicState?.venue.name ?? slug,
      session.venues,
    )
    document.title = 'No access — QueueLess'
    return
  }

  let latest: VenueState | null = null
  let flashTimer = 0

  const isEditing = () => {
    const active = document.activeElement
    return (
      active instanceof HTMLElement &&
      view.contains(active) &&
      (active.tagName === 'INPUT' ||
        active.tagName === 'SELECT' ||
        active.tagName === 'TEXTAREA')
    )
  }

  const flash = (message: string, tone: 'ok' | 'error' = 'ok') => {
    const element = view.querySelector<HTMLElement>('#staff-flash')
    if (!element) return
    window.clearTimeout(flashTimer)
    element.hidden = false
    element.textContent = message
    element.className = `staff-flash ${tone}`
    flashTimer = window.setTimeout(() => {
      element.hidden = true
    }, 4000)
  }

  const paint = (state: VenueState) => {
    latest = state
    view.innerHTML = consoleMarkup(state)
  }

  const refresh = async (force = false) => {
    try {
      const state = await api.venue(slug)
      if (!force && isEditing()) {
        latest = state
        return
      }
      paint(state)
    } catch (cause) {
      const element = view.querySelector<HTMLElement>('#staff-flash')
      if (element) {
        element.hidden = false
        element.className = 'staff-flash error'
        element.textContent =
          cause instanceof Error ? cause.message : 'Could not refresh.'
      }
    }
  }

  await refresh(true)
  if (!latest) {
    view.innerHTML =
      '<div class="wrap empty-page"><h1>Console unavailable.</h1><p>Check the venue link and try again.</p><a class="btn btn-primary" href="/">Back to QueueLess</a></div>'
    return
  }

  view.addEventListener('click', async (event) => {
    const button = (event.target as HTMLElement).closest<HTMLButtonElement>(
      '[data-action]',
    )
    if (!button || button.disabled) return
    const action = button.dataset.action
    const ticketId = button.dataset.ticket
    const serviceId = button.dataset.service
    button.disabled = true
    try {
      if (action === 'next' && serviceId) {
        const result = await api.next(serviceId)
        await refresh(true)
        flash(
          result.called
            ? `Called ${result.called.code} to the desk.`
            : 'No one is waiting in that queue.',
          result.called ? 'ok' : 'error',
        )
      } else if (action === 'priority' && ticketId) {
        const on = button.dataset.priority === '1'
        await api.setPriority(ticketId, on)
        await refresh(true)
        flash(
          on ? 'Marked as a priority visit.' : 'Returned to the standard queue.',
        )
      } else if (action === 'call' && ticketId) {
        await api.call(ticketId)
        await refresh(true)
        flash('Ticket called to the desk.')
      } else if (action === 'done' && ticketId) {
        await api.setStatus(ticketId, 'done')
        await refresh(true)
        flash('Marked as served.')
      } else if (action === 'skip' && ticketId) {
        await api.setStatus(ticketId, 'skipped')
        await refresh(true)
        flash('Marked as a no-show.', 'error')
      }
    } catch (cause) {
      button.disabled = false
      flash(
        cause instanceof Error ? cause.message : 'That action did not work.',
        'error',
      )
    }
  })

  view.addEventListener('change', async (event) => {
    const input = event.target as HTMLInputElement
    try {
      if (input.matches('[data-avg]')) {
        const value = Math.min(240, Math.max(1, Number(input.value) || 1))
        input.disabled = true
        await api.patchService(input.dataset.avg!, { avgMinutes: value })
        await refresh(true)
        flash('Average service time updated.')
      } else if (input.matches('[data-active]')) {
        input.disabled = true
        await api.patchService(input.dataset.active!, {
          active: input.checked,
        })
        await refresh(true)
        flash(input.checked ? 'Queue opened.' : 'Queue paused.', input.checked ? 'ok' : 'error')
      }
    } catch (cause) {
      input.disabled = false
      flash(
        cause instanceof Error ? cause.message : 'Could not save that change.',
        'error',
      )
    }
  })

  view.addEventListener('submit', async (event) => {
    event.preventDefault()
    const form = event.target as HTMLFormElement
    if (form.id !== 'add-service') return
    const data = new FormData(form)
    const name = String(data.get('name') ?? '').trim()
    const avgMinutes = Number(data.get('avgMinutes') ?? 0)
    const description = String(data.get('description') ?? '').trim()
    if (!name || !avgMinutes) return
    const button = form.querySelector<HTMLButtonElement>('button')
    if (button) button.disabled = true
    try {
      await api.addService(slug, {
        name,
        avgMinutes,
        description: description || undefined,
      })
      await refresh(true)
      flash(`Added “${name}” to the console.`)
    } catch (cause) {
      if (button) button.disabled = false
      flash(
        cause instanceof Error ? cause.message : 'Could not add that queue.',
        'error',
      )
    }
  })

  const timer = window.setInterval(() => {
    if (document.hidden) return
    void refresh(false)
  }, 4000)
  window.addEventListener('pagehide', () => window.clearInterval(timer), {
    once: true,
  })
}
