import { api } from '../api'
import type { ServiceState, VenueState } from '../../shared'
import {
  drawQr,
  escapeHtml,
  joinUrl,
  page,
  waitLabel,
} from '../ui'

function serviceRow(service: ServiceState): string {
  const waiting = service.waiting.length
  const priority = service.waiting.filter((ticket) => ticket.priority).length
  const next = service.waiting[0]?.code
  return `<article class="service-row ${service.active ? '' : 'is-paused'}">
    <div class="service-main">
      <div class="service-title">
        <h3>${escapeHtml(service.name)}</h3>
        <span class="prefix-badge">${escapeHtml(service.prefix)}</span>
      </div>
      <p>${escapeHtml(service.description)}</p>
      <div class="service-stats">
        ${
          service.active
            ? `<span class="dot-live"></span>
               <span>${waiting === 0 ? 'Queue clear' : `${waiting} waiting`}</span>
               ${priority ? `<span class="prio-badge small">${priority} priority</span>` : ''}
               <span class="sep">·</span>
               <span>${waitLabel(service.estimatedWaitMinutes)}</span>
               <span class="sep">·</span>
               <span>${service.avgMinutes} min each</span>`
            : `<span class="paused-label">Not accepting walk-ins right now</span>
               <span class="sep">·</span>
               <span>${service.avgMinutes} min each</span>`
        }
      </div>
    </div>
    <div class="service-action">
      <button class="btn btn-primary" data-join="${escapeHtml(service.id)}" ${service.active ? '' : 'disabled'}>
        ${service.active ? 'Take a number' : 'Paused'}
      </button>
      <span class="next-note">${
        service.active
          ? next
            ? `Next up <b class="mono">${escapeHtml(next)}</b>`
            : 'You’d be first in line'
          : 'Ask at the desk'
      }</span>
    </div>
  </article>`
}

function venueMarkup(state: VenueState): string {
  const { venue, stats } = state
  return `<div class="wrap venue-page">
    <a class="back-link" href="/">← All venues</a>
    <header class="venue-header">
      <div class="venue-heading">
        <span class="kind-pill accent-${escapeHtml(venue.accent)}">${escapeHtml(venue.kind)}</span>
        <h1>${escapeHtml(venue.name)}</h1>
        <p class="venue-meta">${escapeHtml(venue.address)} <span class="sep">·</span> ${escapeHtml(venue.hours)}</p>
      </div>
      <div class="venue-live" id="venue-live">
        <div><strong>${stats.waiting}</strong><span>waiting now</span></div>
        <div><strong>${waitLabel(stats.avgWaitMinutes)}</strong><span>typical wait</span></div>
      </div>
    </header>

    <div class="venue-layout">
      <section class="services-panel">
        <div class="panel-head">
          <div>
            <h2>Choose a service</h2>
            <p>Take a number and we’ll keep your place.</p>
          </div>
        </div>
        <div class="join-bar">
          <label class="field-inline">
            <span>First name <em>(optional)</em></span>
            <input id="visitor-name" maxlength="40" placeholder="e.g. Sam" autocomplete="given-name" />
          </label>
          <label class="field-check">
            <input id="visitor-priority" type="checkbox" />
            <span>Priority visit<em>Emergency, assisted or time-sensitive</em></span>
          </label>
        </div>
        <p id="join-error" class="form-error" role="alert" hidden></p>
        <div id="service-list" class="service-list">
          ${state.services.map(serviceRow).join('')}
        </div>
        <p class="panel-foot">Numbers are called in the order they’re taken — priority visits first. Watch your ticket for updates.</p>
      </section>

      <aside class="venue-side">
        <div class="side-card track-card">
          <span class="eyebrow">Already have a number?</span>
          <h2>Track your ticket</h2>
          <form id="track-form" class="track-form">
            <label class="sr-only" for="track-code">Ticket code</label>
            <input id="track-code" placeholder="W-014" autocomplete="off" spellcheck="false" />
            <button class="btn btn-dark" type="submit">Track</button>
          </form>
          <p id="track-error" class="form-error" role="alert" hidden></p>
        </div>

        <div class="side-card qr-card">
          <canvas id="venue-qr" aria-label="QR code to open this join page"></canvas>
          <div>
            <strong>Scan to join</strong>
            <span class="mono">/q/${escapeHtml(venue.slug)}</span>
            <p>Point a phone camera here to open this page.</p>
          </div>
        </div>

        <a class="side-card staff-strip" href="/staff/${escapeHtml(venue.slug)}">
          <span>
            <strong>Running this desk?</strong>
            <em>Open the staff console</em>
          </span>
          <span aria-hidden="true">→</span>
        </a>
      </aside>
    </div>
  </div>`
}

export async function venue(root: HTMLElement, slug: string): Promise<void> {
  let state: VenueState
  try {
    state = await api.venue(slug)
  } catch (cause) {
    root.innerHTML = page(`<div class="wrap empty-page">
      <span class="eyebrow">Venue</span>
      <h1>We couldn’t find that queue.</h1>
      <p>${escapeHtml(cause instanceof Error ? cause.message : 'Please try again.')}</p>
      <a class="btn btn-primary" href="/">See all venues</a>
    </div>`)
    return
  }

  root.innerHTML = page(venueMarkup(state))
  const serviceList = root.querySelector<HTMLElement>('#service-list')!
  const nameInput = root.querySelector<HTMLInputElement>('#visitor-name')
  const priorityInput =
    root.querySelector<HTMLInputElement>('#visitor-priority')
  const joinError = root.querySelector<HTMLElement>('#join-error')!
  const venueQr = root.querySelector<HTMLCanvasElement>('#venue-qr')
  if (venueQr) void drawQr(venueQr, joinUrl(slug), 150)

  serviceList.addEventListener('click', async (event) => {
    const button = (event.target as HTMLElement).closest<HTMLButtonElement>(
      '[data-join]',
    )
    if (!button || button.disabled) return
    const original = button.textContent
    button.disabled = true
    button.textContent = 'Reserving…'
    joinError.hidden = true
    try {
      const ticket = await api.join(
        slug,
        button.dataset.join!,
        nameInput?.value,
        priorityInput?.checked ?? false,
      )
      location.assign(`/t/${encodeURIComponent(ticket.code)}`)
    } catch (cause) {
      joinError.hidden = false
      joinError.textContent =
        cause instanceof Error ? cause.message : 'Could not join this queue.'
      button.disabled = false
      button.textContent = original
    }
  })

  const trackForm = root.querySelector<HTMLFormElement>('#track-form')!
  const trackInput = root.querySelector<HTMLInputElement>('#track-code')!
  const trackError = root.querySelector<HTMLElement>('#track-error')!
  trackForm.addEventListener('submit', (event) => {
    event.preventDefault()
    const code = trackInput.value.trim().toUpperCase()
    if (!code) {
      trackError.hidden = false
      trackError.textContent = 'Enter the code printed on your ticket.'
      return
    }
    location.assign(`/t/${encodeURIComponent(code)}`)
  })

  const timer = window.setInterval(async () => {
    if (document.hidden) return
    try {
      const next = await api.venue(slug)
      serviceList.innerHTML = next.services.map(serviceRow).join('')
      const live = root.querySelector<HTMLElement>('#venue-live')
      if (live)
        live.innerHTML = `<div><strong>${next.stats.waiting}</strong><span>waiting now</span></div>
          <div><strong>${waitLabel(next.stats.avgWaitMinutes)}</strong><span>typical wait</span></div>`
    } catch {
      /* keep the last good snapshot */
    }
  }, 5000)

  window.addEventListener('pagehide', () => window.clearInterval(timer), {
    once: true,
  })
}
