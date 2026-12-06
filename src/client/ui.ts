import QRCode from 'qrcode'
import { api } from './api'

export const escapeHtml = (value: unknown): string =>
  String(value ?? '').replace(
    /[&<>"']/g,
    (character) =>
      ({
        '&': '&amp;',
        '<': '&lt;',
        '>': '&gt;',
        '"': '&quot;',
        "'": '&#39;',
      })[character]!,
  )

export function siteHeader(): string {
  return `<header class="site-header">
  <div class="topbar">
    <div class="wrap topbar-inner">
      <span>Riverton · walk-in queues</span>
      <span>No app · no account</span>
    </div>
  </div>
  <div class="wrap header-inner">
    <a class="brand" href="/" aria-label="QueueLess home">
      <span class="brand-mark" aria-hidden="true">Q</span>
      <span class="brand-name">QueueLess</span>
    </a>
    <nav class="site-nav" aria-label="Main">
      <a href="/#venues">Venues</a>
      <a href="/register">Register</a>
      <a href="/board/northgate-health">Live board</a>
      <span class="nav-auth" id="nav-auth"><a href="/signin">Staff sign-in</a></span>
      <a class="nav-cta" href="/staff/northgate-health">Staff console</a>
    </nav>
  </div>
</header>`
}

export function siteFooter(): string {
  return `<footer class="site-footer">
  <div class="wrap footer-inner">
    <div>
      <span class="brand-mark small" aria-hidden="true">Q</span>
      <strong>QueueLess</strong>
      <span class="footer-note">Digital numbers for physical queues.</span>
    </div>
    <p>Demo venues in Riverton · no app, no account needed.</p>
  </div>
</footer>`
}

export function page(content: string): string {
  return `${siteHeader()}<main class="page">${content}</main>${siteFooter()}`
}

/* The header is static markup, so the signed-in state is painted in after the
   page renders. Only the staff area depends on it. */
export async function syncNav(): Promise<void> {
  const slot = document.querySelector<HTMLElement>('#nav-auth')
  if (!slot) return
  try {
    const session = await api.session()
    if (!session.user) {
      slot.innerHTML = '<a href="/signin">Staff sign-in</a>'
      return
    }
    slot.innerHTML = `<span class="nav-user" title="${escapeHtml(session.user.email)}">${escapeHtml(session.user.email)}</span>
      <button type="button" class="nav-signout" data-signout>Sign out</button>`
  } catch {
    slot.innerHTML = '<a href="/signin">Staff sign-in</a>'
  }
}

export function waitLabel(minutes: number): string {
  if (minutes <= 0) return 'No wait'
  if (minutes < 2) return 'About a minute'
  if (minutes < 60) return `About ${minutes} min`
  const hours = Math.floor(minutes / 60)
  const rest = minutes % 60
  return rest ? `About ${hours} hr ${rest} min` : `About ${hours} hr`
}

export function etaClock(minutes: number): string {
  return new Date(Date.now() + Math.max(0, minutes) * 60_000).toLocaleTimeString(
    [],
    { hour: 'numeric', minute: '2-digit' },
  )
}

export function timeLabel(timestamp: number): string {
  return new Date(timestamp).toLocaleTimeString([], {
    hour: 'numeric',
    minute: '2-digit',
  })
}

export function agoLabel(timestamp: number, now = Date.now()): string {
  const minutes = Math.max(0, Math.round((now - timestamp) / 60_000))
  if (minutes < 1) return 'just now'
  if (minutes === 1) return '1 min'
  if (minutes < 60) return `${minutes} min`
  return `${Math.floor(minutes / 60)} hr ${minutes % 60} min`
}

export function joinUrl(slug: string): string {
  return `${location.origin}/q/${slug}`
}

export function ticketUrl(code: string): string {
  return `${location.origin}/t/${code}`
}

export async function drawQr(
  canvas: HTMLCanvasElement,
  text: string,
  width: number,
): Promise<void> {
  try {
    await QRCode.toCanvas(canvas, text, {
      width,
      margin: 1,
      errorCorrectionLevel: 'M',
      color: { dark: '#10241d', light: '#fffdf8' },
    })
  } catch {
    canvas.hidden = true
  }
}

export function notFound(root: HTMLElement): void {
  root.innerHTML = page(`<div class="wrap empty-page">
    <span class="eyebrow">404</span>
    <h1>That page isn’t in the queue.</h1>
    <p>Check the link, or start again from the venue list.</p>
    <a class="btn btn-primary" href="/">Back to QueueLess</a>
  </div>`)
}

export async function copyText(text: string): Promise<void> {
  try {
    await navigator.clipboard.writeText(text)
  } catch {
    /* clipboard access is optional */
  }
}
