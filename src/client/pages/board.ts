import { api } from '../api'
import type { ServiceState, VenueState } from '../../shared'
import { drawQr, escapeHtml, joinUrl, waitLabel } from '../ui'

function boardService(service: ServiceState): string {
  const current = service.current
  const next = service.waiting.slice(0, 3)
  return `<section class="board-service ${service.active ? '' : 'is-paused'}">
    <header>
      <h2>${escapeHtml(service.name)}</h2>
      <span class="board-prefix">${escapeHtml(service.prefix)}</span>
    </header>
    <p class="board-now-label">Now serving</p>
    <div class="board-now">${current ? escapeHtml(current.code) : '<span class="board-idle">—</span>'}</div>
    <div class="board-next">
      <span>Next</span>
      <div class="board-next-codes">${
        next.length
          ? next
              .map(
                (ticket) =>
                  `<b${ticket.priority ? ' class="is-priority"' : ''}>${escapeHtml(ticket.code)}</b>`,
              )
              .join('')
          : '<em>Queue clear</em>'
      }</div>
    </div>
    <footer>
      <span>${service.waiting.length} waiting</span>
      <span>${service.active ? waitLabel(service.estimatedWaitMinutes) : 'Paused'}</span>
    </footer>
  </section>`
}

function boardMarkup(state: VenueState): string {
  const { venue, stats } = state
  return `<div class="board">
    <header class="board-head">
      <div class="board-brand">
        <span class="brand-mark" aria-hidden="true">Q</span>
        <span class="brand-name">QueueLess</span>
        <span class="board-kind">${escapeHtml(venue.kind)}</span>
      </div>
      <div class="board-venue">
        <h1>${escapeHtml(venue.name)}</h1>
        <p>${escapeHtml(venue.address)} <span class="sep">·</span> ${escapeHtml(venue.hours)}</p>
      </div>
      <div class="board-clock">
        <strong id="board-clock">${new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</strong>
        <span>${new Date().toLocaleDateString([], { weekday: 'long', day: 'numeric', month: 'long' })}</span>
      </div>
    </header>

    <div class="board-grid">
      ${state.services.map(boardService).join('')}
    </div>

    <footer class="board-foot">
      <div class="board-join">
        <div class="board-qr-frame"><canvas id="board-qr" aria-label="QR code to join this queue"></canvas></div>
        <div>
          <strong>Scan to join the queue</strong>
          <span class="mono">/q/${escapeHtml(venue.slug)}</span>
        </div>
      </div>
      <p class="board-note">Watch this screen — your number appears under <em>Now serving</em>.</p>
      <div class="board-total">
        <strong>${stats.waiting}</strong>
        <span>waiting</span>
      </div>
    </footer>
  </div>`
}

export async function board(root: HTMLElement, slug: string): Promise<void> {
  root.innerHTML = '<div class="board board-loading">Loading the board…</div>'
  let state: VenueState
  try {
    state = await api.venue(slug)
  } catch (cause) {
    root.innerHTML = `<div class="board board-loading">
      <p>${escapeHtml(cause instanceof Error ? cause.message : 'Queue unavailable.')}</p>
      <a class="btn btn-light" href="/">Back to QueueLess</a>
    </div>`
    return
  }

  const paint = (next: VenueState) => {
    state = next
    root.innerHTML = boardMarkup(state)
    const canvas = document.querySelector<HTMLCanvasElement>('#board-qr')
    if (canvas) void drawQr(canvas, joinUrl(slug), 148)
  }
  paint(state)

  const clock = window.setInterval(() => {
    const element = document.querySelector<HTMLElement>('#board-clock')
    if (element)
      element.textContent = new Date().toLocaleTimeString([], {
        hour: '2-digit',
        minute: '2-digit',
      })
  }, 1000)

  const timer = window.setInterval(async () => {
    if (document.hidden) return
    try {
      paint(await api.venue(slug))
    } catch {
      /* keep the last good board */
    }
  }, 4000)

  window.addEventListener(
    'pagehide',
    () => {
      window.clearInterval(timer)
      window.clearInterval(clock)
    },
    { once: true },
  )
}
