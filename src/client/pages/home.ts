import { api } from '../api'
import type { VenueSummary } from '../../shared'
import {
  drawQr,
  escapeHtml,
  joinUrl,
  page,
  waitLabel,
} from '../ui'

function venueCard(venue: VenueSummary): string {
  const clear = venue.waiting === 0
  const open = venue.services.filter((service) => service.active)
  return `<a class="venue-card accent-${escapeHtml(venue.accent)}" href="/q/${encodeURIComponent(venue.slug)}">
    <div class="venue-top">
      <span class="kind-pill">${escapeHtml(venue.kind)}</span>
      <span class="live-flag"><i></i> live</span>
    </div>
    <h3>${escapeHtml(venue.name)}</h3>
    <p class="venue-address">${escapeHtml(venue.address)}</p>
    <div class="venue-wait">
      <div class="venue-count">
        <strong>${venue.waiting}</strong>
        <span>${venue.waiting === 1 ? 'person waiting' : 'people waiting'}</span>
      </div>
      <div class="venue-eta">
        <span>Next in</span>
        <strong>${clear ? 'Walk right in' : waitLabel(venue.bestWaitMinutes)}</strong>
      </div>
    </div>
    <ul class="venue-services">
      ${open
        .slice(0, 3)
        .map(
          (service) =>
            `<li><span>${escapeHtml(service.name)}</span><i class="venue-leader" aria-hidden="true"></i><em>${service.waiting ? `${service.waiting} · ${waitLabel(service.estimatedWaitMinutes)}` : 'clear'}</em></li>`,
        )
        .join('')}
    </ul>
    <span class="venue-link"><span>Join the queue</span><span aria-hidden="true">→</span></span>
  </a>`
}

function railItem(venue: VenueSummary): string {
  return `<a class="rail-item" href="/q/${encodeURIComponent(venue.slug)}">
    <span class="rail-kind">${escapeHtml(venue.kind)}</span>
    <span class="rail-name">${escapeHtml(venue.name)}</span>
    <span class="rail-wait"><strong>${venue.waiting}</strong> waiting · ${waitLabel(venue.bestWaitMinutes)}</span>
  </a>`
}

export async function home(root: HTMLElement): Promise<void> {
  root.innerHTML = page(`
    <section class="hero wrap">
      <div class="hero-copy">
        <span class="eyebrow"><span class="idx">01</span> Physical queues, quietly organised</span>
        <h1>Your place in line,<br /><em>without the line.</em></h1>
        <p class="lede">QueueLess gives every visitor a digital number, an honest wait estimate and a live ticket they can check from anywhere. Clinics, salons and service desks keep the room calm and the queue moving.</p>
        <div class="hero-actions">
          <a class="btn btn-primary" href="#venues">Find a queue <span aria-hidden="true">→</span></a>
          <a class="btn btn-ghost" href="/staff/northgate-health">Open staff console</a>
        </div>
        <ul class="hero-points">
          <li>Nothing to install</li>
          <li>Scan a QR to join</li>
          <li>Updates every few seconds</li>
        </ul>
      </div>
      <div class="hero-stage">
        <div class="stage-field" aria-hidden="true"></div>
        <article class="ticket-card hero-ticket">
          <div class="ticket-head">
            <div>
              <span class="ticket-eyebrow">Northgate Community Health</span>
              <span class="ticket-service">Walk-in clinic</span>
            </div>
            <span class="ticket-sample">Sample</span>
          </div>
          <div class="ticket-body">
            <div class="ticket-window">
              <span class="ticket-label">Your number</span>
              <div class="ticket-code">W-014</div>
            </div>
            <div class="ticket-meta">
              <div><span>People ahead</span><strong>2</strong></div>
              <div><span>Est. wait</span><strong>14 min</strong></div>
              <div><span>Called at</span><strong>2:35 PM</strong></div>
            </div>
          </div>
          <div class="ticket-tear" aria-hidden="true"></div>
          <div class="ticket-stub">
            <div>
              <span>Check in from anywhere</span>
              <strong class="mono">/t/W-014</strong>
            </div>
            <canvas class="ticket-qr" id="hero-qr" aria-label="Sample ticket QR code"></canvas>
          </div>
        </article>
        <div class="floating-chip chip-b">~14 min</div>
      </div>

      <div class="hero-rail">
        <div class="hero-rail-head"><span>Live waits</span><b>Riverton</b></div>
        <div class="hero-rail-items" id="hero-rail" aria-live="polite">
          ${[0, 1, 2].map(() => '<span class="rail-item rail-skeleton"></span>').join('')}
        </div>
      </div>
    </section>

    <section id="venues" class="wrap section">
      <div class="section-head">
        <div>
          <span class="eyebrow"><span class="idx">02</span> Live now</span>
          <h2>Choose where you’re queuing</h2>
        </div>
        <p>Real queues from three Riverton venues. Take a number and keep your phone in your pocket until it’s your turn.</p>
      </div>
      <div id="venue-grid" class="venue-grid" aria-live="polite">
        ${[0, 1, 2].map(() => '<div class="venue-card skeleton"></div>').join('')}
      </div>
      <p id="venue-error" class="form-error" hidden></p>
    </section>

    <section class="band">
      <div class="wrap band-inner">
        <div class="band-copy">
          <span class="eyebrow light"><span class="idx">03</span> How it works</span>
          <h2>A queue that respects everyone’s time.</h2>
          <p>No shouting numbers across a waiting room, no guessing whether you have time for a coffee. Everyone sees the same live picture.</p>
        </div>
        <ol class="steps">
          <li>
            <span class="step-number">01</span>
            <div><h3>Take a number</h3><p>Scan the QR at the door or open the venue page. Pick the service you need.</p></div>
          </li>
          <li>
            <span class="step-number">02</span>
            <div><h3>Walk away</h3><p>Your ticket shows your place and an estimate that updates as the queue moves.</p></div>
          </li>
          <li>
            <span class="step-number">03</span>
            <div><h3>Come back when it’s time</h3><p>The ticket switches to “It’s your turn” the moment staff call your number.</p></div>
          </li>
        </ol>
      </div>
    </section>

    <section class="wrap section qr-section">
      <div class="qr-panel">
        <div class="qr-copy">
          <span class="eyebrow light"><span class="idx">04</span> At the door</span>
          <h2>Put the queue on the wall.</h2>
          <p>Print one page, stick it by the entrance. Visitors scan, take a number, and the waiting room gets quieter. The live board shows the room what’s being called.</p>
          <div class="qr-actions">
            <a class="btn btn-outline-light" href="/board/northgate-health">See a live board</a>
            <a class="btn btn-outline-light" href="/q/northgate-health">Try the join page</a>
          </div>
        </div>
        <div class="qr-frame">
          <canvas id="door-qr" aria-label="QR code to join the Northgate queue"></canvas>
          <div class="qr-caption">
            <strong>Scan to join</strong>
            <span class="mono">/q/northgate-health</span>
          </div>
        </div>
      </div>
    </section>

    <section class="cta">
      <div class="wrap cta-inner">
        <h2>Keep the queue, lose the crowd.</h2>
        <p>Set up a service desk in minutes. Staff call numbers from any browser; visitors use the phone in their hand.</p>
        <div class="cta-actions">
          <a class="btn btn-primary" href="/register">Set up your location <span aria-hidden="true">→</span></a>
          <a class="btn btn-ghost" href="/staff/northgate-health">Open the demo console</a>
        </div>
      </div>
    </section>
  `)

  const heroQr = document.querySelector<HTMLCanvasElement>('#hero-qr')
  if (heroQr) void drawQr(heroQr, joinUrl('northgate-health'), 84)
  const doorQr = document.querySelector<HTMLCanvasElement>('#door-qr')
  if (doorQr) void drawQr(doorQr, joinUrl('northgate-health'), 188)

  try {
    const venues = await api.venues()
    const grid = document.querySelector<HTMLElement>('#venue-grid')
    if (grid) grid.innerHTML = venues.map(venueCard).join('')
    const rail = document.querySelector<HTMLElement>('#hero-rail')
    if (rail) rail.innerHTML = venues.slice(0, 3).map(railItem).join('')
  } catch (cause) {
    const grid = document.querySelector<HTMLElement>('#venue-grid')
    const rail = document.querySelector<HTMLElement>('#hero-rail')
    const message = document.querySelector<HTMLElement>('#venue-error')
    if (grid) grid.innerHTML = ''
    if (rail) rail.innerHTML = ''
    if (message) {
      message.hidden = false
      message.textContent =
        cause instanceof Error ? cause.message : 'Could not load venues.'
    }
  }

  if (location.hash === '#venues')
    document.getElementById('venues')?.scrollIntoView({ block: 'start' })
}
