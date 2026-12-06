import { api } from '../api'
import { escapeHtml, page } from '../ui'

function safeNext(): string {
  const next = new URLSearchParams(location.search).get('next')
  return next && next.startsWith('/') && !next.startsWith('//') ? next : ''
}

/* Seeded demo credentials are only advertised by the local dev server; a
   production build must not print a working login on the page. */
const demoCredentials = import.meta.env.DEV
  ? `<div class="auth-demo">
    <strong>Demo staff account</strong>
    <p><span class="mono">staff@queueless.test</span> · <span class="mono">queueless-demo</span></p>
    <p>Owns the three seeded demo venues only. Delete it before using real customer names.</p>
  </div>`
  : ''

const formMarkup = `<div class="wrap narrow auth-page">
  <a class="back-link" href="/">← QueueLess</a>
  <span class="eyebrow">Staff access</span>
  <h1>Sign in to your desk.</h1>
  <p class="auth-lede">Calling tickets and registering a location need an account. Visitors still join a queue with no sign-in at all.</p>

  <div class="auth-card">
    <div class="auth-tabs" role="tablist" aria-label="Staff account">
      <button class="auth-tab is-active" type="button" role="tab" aria-selected="true" data-tab="in">Sign in</button>
      <button class="auth-tab" type="button" role="tab" aria-selected="false" data-tab="up">Create account</button>
    </div>

    <form id="signin-form" class="auth-form" data-panel="in">
      <label>Email
        <input name="email" type="email" required autocomplete="username" placeholder="you@clinic.test" />
      </label>
      <label>Password
        <input name="password" type="password" required minlength="8" autocomplete="current-password" />
      </label>
      <p class="form-error" data-error hidden></p>
      <button class="btn btn-primary" type="submit">Sign in <span aria-hidden="true">→</span></button>
    </form>

    <form id="signup-form" class="auth-form" data-panel="up" hidden>
      <label>Your name
        <input name="name" required maxlength="60" autocomplete="name" placeholder="Sam Okafor" />
      </label>
      <label>Email
        <input name="email" type="email" required autocomplete="username" placeholder="you@clinic.test" />
      </label>
      <label>Password
        <input name="password" type="password" required minlength="8" autocomplete="new-password" />
      </label>
      <p class="form-hint">At least 8 characters. You’ll manage every location this account registers.</p>
      <p class="form-error" data-error hidden></p>
      <button class="btn btn-primary" type="submit">Create account <span aria-hidden="true">→</span></button>
    </form>
  </div>

  ${demoCredentials}
</div>`

function signedInMarkup(name: string, email: string, venues: Array<{ slug: string; name: string }>): string {
  return `<div class="wrap narrow auth-page">
    <a class="back-link" href="/">← QueueLess</a>
    <span class="eyebrow">Staff access</span>
    <h1>You’re signed in.</h1>
    <p class="auth-lede">${escapeHtml(name)} · ${escapeHtml(email)}</p>

    <div class="auth-card">
      <span class="eyebrow">Your locations</span>
      ${
        venues.length
          ? `<ul class="auth-venues">${venues
              .map(
                (venue) =>
                  `<li><a href="/staff/${escapeHtml(venue.slug)}">${escapeHtml(venue.name)} <span aria-hidden="true">→</span></a></li>`,
              )
              .join('')}</ul>`
          : '<p class="auth-empty">No locations yet. Register one to open its staff console.</p>'
      }
      <div class="auth-actions">
        <a class="btn btn-primary" href="/register">Register a location <span aria-hidden="true">→</span></a>
        <button class="btn btn-ghost" type="button" data-signout>Sign out</button>
      </div>
    </div>
  </div>`
}

function showPanel(root: HTMLElement, tab: 'in' | 'up'): void {
  root.querySelectorAll<HTMLElement>('.auth-tab').forEach((button) => {
    const active = button.dataset.tab === tab
    button.classList.toggle('is-active', active)
    button.setAttribute('aria-selected', String(active))
  })
  root.querySelectorAll<HTMLFormElement>('.auth-form').forEach((form) => {
    form.hidden = form.dataset.panel !== tab
  })
}

function errorFor(form: HTMLFormElement): HTMLElement {
  return form.querySelector<HTMLElement>('[data-error]')!
}

export async function signin(root: HTMLElement): Promise<void> {
  let session: Awaited<ReturnType<typeof api.session>>
  try {
    session = await api.session()
  } catch {
    session = { user: null, venues: [] }
  }

  const next = safeNext()
  if (session.user) {
    if (next) {
      location.assign(next)
      return
    }
    root.innerHTML = page(signedInMarkup(session.user.name, session.user.email, session.venues))
    document.title = 'Staff access — QueueLess'
    return
  }

  root.innerHTML = page(formMarkup)
  document.title = 'Staff sign-in — QueueLess'

  root.querySelectorAll<HTMLButtonElement>('.auth-tab').forEach((button) => {
    button.addEventListener('click', () => showPanel(root, button.dataset.tab as 'in' | 'up'))
  })

  const signInForm = root.querySelector<HTMLFormElement>('#signin-form')!
  const signUpForm = root.querySelector<HTMLFormElement>('#signup-form')!

  const submit = async (
    form: HTMLFormElement,
    action: (data: FormData) => Promise<unknown>,
    label: string,
  ) => {
    const error = errorFor(form)
    const button = form.querySelector<HTMLButtonElement>('button[type="submit"]')!
    const original = button.innerHTML
    error.hidden = true
    button.disabled = true
    button.textContent = `${label}…`
    try {
      await action(new FormData(form))
      location.assign(next || '/')
    } catch (cause) {
      error.hidden = false
      error.textContent =
        cause instanceof Error ? cause.message : 'That did not work. Try again.'
      button.disabled = false
      button.innerHTML = original
    }
  }

  signInForm.addEventListener('submit', (event) => {
    event.preventDefault()
    const data = new FormData(signInForm)
    void submit(
      signInForm,
      () =>
        api.signIn(String(data.get('email') ?? ''), String(data.get('password') ?? '')),
      'Signing in',
    )
  })

  signUpForm.addEventListener('submit', (event) => {
    event.preventDefault()
    const data = new FormData(signUpForm)
    void submit(
      signUpForm,
      () =>
        api.signUp(
          String(data.get('name') ?? ''),
          String(data.get('email') ?? ''),
          String(data.get('password') ?? ''),
        ),
      'Creating account',
    )
  })
}
