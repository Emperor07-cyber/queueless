import { api } from '../api'
import type { TicketView } from '../../shared'
import {
  agoLabel,
  drawQr,
  escapeHtml,
  etaClock,
  page,
  ticketUrl,
  timeLabel,
} from '../ui'

const statusLabel: Record<TicketView['status'], string> = {
  waiting: 'In the queue',
  called: 'It’s your turn',
  done: 'Served',
  skipped: 'Missed',
  cancelled: 'Cancelled',
}

function statusPanel(ticket: TicketView): string {
  const ahead = ticket.waitingAhead ?? 0
  if (ticket.status === 'waiting') {
    return `<div class="status-panel is-waiting">
      <div class="status-icon wait" aria-hidden="true">◷</div>
      <div>
        <h2>You’re in the queue.</h2>
        <p>${ahead === 0 ? 'You’re next — stay close.' : `${ahead} ${ahead === 1 ? 'person is' : 'people are'} ahead of you.`} We estimate <strong>${ticket.etaMinutes ?? 0} min</strong>, around ${escapeHtml(etaClock(ticket.etaMinutes ?? 0))}.</p>
        <p class="status-hint">${ticket.priority ? 'Priority visits are called ahead of the standard queue. ' : ''}Keep this page open, or come back to it with your code. It updates on its own.</p>
      </div>
    </div>`
  }
  if (ticket.status === 'called') {
    return `<div class="status-panel is-called">
      <div class="status-icon called" aria-hidden="true">!</div>
      <div>
        <h2>It’s your turn.</h2>
        <p>Head to the <strong>${escapeHtml(ticket.service.name)}</strong> desk now and show <strong class="mono">${escapeHtml(ticket.code)}</strong>.</p>
        <p class="status-hint">Called at ${escapeHtml(timeLabel(ticket.calledAt ?? Date.now()))}. If you miss your call, speak to the desk.</p>
      </div>
    </div>`
  }
  if (ticket.status === 'done') {
    return `<div class="status-panel is-done">
      <div class="status-icon done" aria-hidden="true">✓</div>
      <div>
        <h2>All done — thanks for visiting.</h2>
        <p>Your number was served at ${escapeHtml(timeLabel(ticket.completedAt ?? Date.now()))}. We hope it was quick.</p>
        <a class="text-link" href="/q/${escapeHtml(ticket.venue.slug)}">Need something else? Take another number →</a>
      </div>
    </div>`
  }
  if (ticket.status === 'skipped') {
    return `<div class="status-panel is-missed">
      <div class="status-icon missed" aria-hidden="true">×</div>
      <div>
        <h2>You were marked as a no-show.</h2>
        <p>The desk called your number and didn’t see you. If you still need help, take a new number or speak to staff.</p>
        <a class="text-link" href="/q/${escapeHtml(ticket.venue.slug)}">Take a new number →</a>
      </div>
    </div>`
  }
  return `<div class="status-panel is-cancelled">
    <div class="status-icon missed" aria-hidden="true">×</div>
    <div>
      <h2>You left the queue.</h2>
      <p>Your number has been cancelled. You can rejoin whenever you’re ready.</p>
      <a class="text-link" href="/q/${escapeHtml(ticket.venue.slug)}">Rejoin the queue →</a>
    </div>
  </div>`
}

function steps(ticket: TicketView): string {
  if (ticket.status !== 'waiting' && ticket.status !== 'called') return ''
  return `<ol class="ticket-steps">
    <li class="is-done"><span>1</span><div><strong>Number taken</strong><em>${escapeHtml(timeLabel(ticket.createdAt))}</em></div></li>
    <li class="${ticket.status === 'waiting' ? 'is-current' : 'is-done'}"><span>2</span><div><strong>In the queue</strong><em>${ticket.status === 'waiting' ? `${ticket.position ?? 1}${ticket.position === 1 ? 'st' : ticket.position === 2 ? 'nd' : ticket.position === 3 ? 'rd' : 'th'} in line` : 'Complete'}</em></div></li>
    <li class="${ticket.status === 'called' ? 'is-current' : ''}"><span>3</span><div><strong>Your turn</strong><em>${ticket.status === 'called' ? 'Now' : 'We’ll update this page'}</em></div></li>
  </ol>`
}

function ticketMarkup(ticket: TicketView): string {
  const position = ticket.status === 'waiting' ? (ticket.waitingAhead ?? 0) : null
  return `<div class="wrap narrow ticket-page">
    <a class="back-link" href="/q/${escapeHtml(ticket.venue.slug)}">← ${escapeHtml(ticket.venue.name)}</a>

    <div class="ticket-page-head">
      <span class="eyebrow">Your ticket</span>
      <span class="live-flag"><i></i>${ticket.status === 'waiting' || ticket.status === 'called' ? 'Updating live' : 'Closed'}</span>
    </div>
    <h1 class="sr-only">Your ticket at ${escapeHtml(ticket.venue.name)}</h1>

    <article class="ticket-card ticket-live">
      <div class="ticket-head">
        <div>
          <span class="ticket-eyebrow">${escapeHtml(ticket.venue.name)}</span>
          <span class="ticket-service">${escapeHtml(ticket.service.name)}</span>
          ${ticket.priority ? '<span class="prio-badge">Priority visit</span>' : ''}
        </div>
        <span class="status-badge status-${ticket.status}">${statusLabel[ticket.status]}</span>
      </div>
      <div class="ticket-body">
        <div class="ticket-window">
          <span class="ticket-label">Your number</span>
          <div class="ticket-code">${escapeHtml(ticket.code)}</div>
        </div>
        <div class="ticket-meta">
          <div>
            <span>${position === null ? 'Position' : 'People ahead'}</span>
            <strong>${position !== null ? position : ticket.status === 'called' ? 'At the desk' : '—'}</strong>
          </div>
          <div>
            <span>${ticket.status === 'waiting' ? 'Est. wait' : 'Status'}</span>
            <strong>${ticket.status === 'waiting' ? `${ticket.etaMinutes ?? 0} min` : statusLabel[ticket.status]}</strong>
          </div>
          <div>
            <span>Joined</span>
            <strong>${escapeHtml(timeLabel(ticket.createdAt))}</strong>
          </div>
        </div>
        ${ticket.name ? `<p class="ticket-name">Booked for <strong>${escapeHtml(ticket.name)}</strong></p>` : ''}
      </div>
      <div class="ticket-tear" aria-hidden="true"></div>
      <div class="ticket-stub">
        <div>
          <span>Keep this ticket to check in</span>
          <strong class="mono">${escapeHtml(ticket.code)}</strong>
          <em>${escapeHtml(ticket.venue.hours)}</em>
        </div>
        <canvas id="ticket-qr" aria-label="QR code for this ticket"></canvas>
      </div>
    </article>

    ${statusPanel(ticket)}
    ${steps(ticket)}

    <div class="ticket-actions">
      ${
        ticket.status === 'waiting' || ticket.status === 'called'
          ? `<button class="btn btn-ghost danger" data-cancel="${escapeHtml(ticket.id)}">Leave the queue</button>`
          : ''
      }
      <a class="btn btn-primary" href="/q/${escapeHtml(ticket.venue.slug)}">Back to ${escapeHtml(ticket.venue.name)} <span aria-hidden="true">→</span></a>
    </div>

    <p class="ticket-foot">Ticket ${escapeHtml(ticket.code)} · joined ${escapeHtml(agoLabel(ticket.createdAt))} ago · ${escapeHtml(ticket.venue.address)}</p>
  </div>`
}

export async function ticketPage(
  root: HTMLElement,
  code: string,
): Promise<void> {
  let ticket: TicketView
  try {
    ticket = await api.ticket(code)
  } catch (cause) {
    root.innerHTML = page(`<div class="wrap empty-page">
      <span class="eyebrow">Ticket</span>
      <h1>We couldn’t find that ticket.</h1>
      <p>${escapeHtml(cause instanceof Error ? cause.message : 'Check the code and try again.')}</p>
      <a class="btn btn-primary" href="/">Find your venue</a>
    </div>`)
    return
  }

  const paint = (next: TicketView) => {
    ticket = next
    root.innerHTML = page(ticketMarkup(ticket))
    const canvas = document.querySelector<HTMLCanvasElement>('#ticket-qr')
    if (canvas) void drawQr(canvas, ticketUrl(ticket.code), 124)
    document.title =
      ticket.status === 'waiting'
        ? `${ticket.code} · ${ticket.waitingAhead ?? 0} ahead — QueueLess`
        : `${ticket.code} · ${statusLabel[ticket.status]} — QueueLess`
  }
  paint(ticket)

  root.addEventListener('click', async (event) => {
    const button = (event.target as HTMLElement).closest<HTMLButtonElement>(
      '[data-cancel]',
    )
    if (!button) return
    if (!window.confirm('Leave the queue? Your number will be cancelled.'))
      return
    button.disabled = true
    try {
      await api.setStatus(button.dataset.cancel!, 'cancelled')
      paint(await api.ticket(code))
    } catch (cause) {
      window.alert(
        cause instanceof Error ? cause.message : 'Could not leave the queue.',
      )
      button.disabled = false
    }
  })

  const timer = window.setInterval(async () => {
    if (document.hidden) return
    try {
      const next = await api.ticket(code)
      const terminal =
        next.status === 'done' ||
        next.status === 'skipped' ||
        next.status === 'cancelled'
      if (
        next.status !== ticket.status ||
        next.waitingAhead !== ticket.waitingAhead ||
        next.position !== ticket.position
      ) {
        paint(next)
      } else {
        ticket = next
      }
      if (terminal) window.clearInterval(timer)
    } catch {
      /* keep the last known ticket */
    }
  }, 5000)

  window.addEventListener('pagehide', () => window.clearInterval(timer), {
    once: true,
  })
}
