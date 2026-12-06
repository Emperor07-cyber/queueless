import { api } from '../api'
import { page } from '../ui'

const markUp = `<div class="wrap narrow register-page">
  <a class="back-link" href="/">← QueueLess</a>
  <span class="eyebrow">Register</span>
  <h1>Put your queue on QueueLess.</h1>
  <p class="register-lede">Register a location and its first queue. You get a join page, a staff console and a live board straight away — visitors need nothing but a phone camera.</p>

  <form id="register-form" class="register-form">
    <label class="wide">Business or location name
      <input name="name" required maxlength="80" placeholder="e.g. Riverside Dental" autocomplete="organization" />
    </label>
    <label>Type
      <select name="kind">
        <option value="Clinic">Clinic</option>
        <option value="Salon">Salon</option>
        <option value="Government">Government</option>
        <option value="Other">Other service desk</option>
      </select>
    </label>
    <label>Opening hours
      <input name="hours" required maxlength="60" value="Mon–Fri · 9:00–17:00" />
    </label>
    <label class="wide">Address
      <input name="address" required maxlength="120" placeholder="12 Mill Street, Riverton" autocomplete="street-address" />
    </label>
    <label>First queue name
      <input name="serviceName" required maxlength="60" placeholder="e.g. Check-ups" />
    </label>
    <label>Average minutes per visit
      <input name="avgMinutes" type="number" min="1" max="240" value="15" required />
    </label>
    <label class="wide">What the queue is for <em>(optional)</em>
      <input name="description" maxlength="160" placeholder="Walk-ins for check-ups and cleanings" />
    </label>

    <div class="register-actions">
      <button class="btn btn-primary" type="submit">Create location <span aria-hidden="true">→</span></button>
      <p id="register-error" class="form-error" role="alert" hidden></p>
    </div>
  </form>

  <p class="demo-note">Creates a real location and queue in this demo database. More queues can be added later from the staff console.</p>
</div>`

function signInGate(): string {
  return `<div class="wrap narrow auth-gate">
    <a class="back-link" href="/">← QueueLess</a>
    <span class="eyebrow">Register</span>
    <h1>Sign in to register a location.</h1>
    <p>New locations belong to the account that creates them, so registration needs a staff account. Visitors can still join queues without one.</p>
    <div class="auth-actions">
      <a class="btn btn-primary" href="/signin?next=/register">Sign in <span aria-hidden="true">→</span></a>
      <a class="btn btn-ghost" href="/">Back to venues</a>
    </div>
  </div>`
}

export async function register(root: HTMLElement): Promise<void> {
  const session = await api.session().catch(() => null)
  if (!session?.user) {
    root.innerHTML = page(signInGate())
    document.title = 'Register your location — QueueLess'
    return
  }

  root.innerHTML = page(markUp)
  document.title = 'Register your location — QueueLess'

  const form = root.querySelector<HTMLFormElement>('#register-form')!
  const error = root.querySelector<HTMLElement>('#register-error')!
  const button = form.querySelector<HTMLButtonElement>('button[type="submit"]')!

  form.addEventListener('submit', async (event) => {
    event.preventDefault()
    const data = new FormData(form)
    const name = String(data.get('name') ?? '').trim()
    const address = String(data.get('address') ?? '').trim()
    const hours = String(data.get('hours') ?? '').trim()
    const serviceName = String(data.get('serviceName') ?? '').trim()
    const kind = String(data.get('kind') ?? 'Other')
    const avgMinutes = Number(data.get('avgMinutes') ?? 0)
    const description = String(data.get('description') ?? '').trim()

    if (!name || !address || !hours || !serviceName || !avgMinutes) {
      error.hidden = false
      error.textContent = 'Fill in the name, address, hours, first queue and average time.'
      return
    }

    button.disabled = true
    button.textContent = 'Creating…'
    error.hidden = true
    try {
      const { slug } = await api.registerVenue({
        name,
        kind,
        address,
        hours,
        serviceName,
        avgMinutes,
        description: description || undefined,
      })
      location.assign(`/staff/${encodeURIComponent(slug)}`)
    } catch (cause) {
      error.hidden = false
      error.textContent =
        cause instanceof Error ? cause.message : 'Could not register that location.'
      button.disabled = false
      button.innerHTML = 'Create location <span aria-hidden="true">→</span>'
    }
  })
}
