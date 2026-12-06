import './styles.css'
import { api } from './api'
import { notFound, syncNav } from './ui'
import { home } from './pages/home'
import { venue } from './pages/venue'
import { ticketPage } from './pages/ticket'
import { staff } from './pages/staff'
import { board } from './pages/board'
import { register } from './pages/register'
import { signin } from './pages/signin'

const root = document.getElementById('app')!

const path = location.pathname.replace(/\/+$/, '') || '/'
const segments = path.split('/').filter(Boolean).map(decodeURIComponent)

async function run() {
  if (path === '/') return home(root)
  if (segments[0] === 'signin' && segments.length === 1) return signin(root)
  if (segments[0] === 'register' && segments.length === 1) return register(root)
  if (segments[0] === 'q' && segments.length === 2)
    return venue(root, segments[1])
  if (segments[0] === 't' && segments.length === 2)
    return ticketPage(root, segments[1].toUpperCase())
  if (segments[0] === 'staff' && segments.length === 2)
    return staff(root, segments[1])
  if (segments[0] === 'board' && segments.length === 2)
    return board(root, segments[1])
  return notFound(root)
}

document.addEventListener('click', async (event) => {
  const button = (event.target as HTMLElement).closest<HTMLElement>(
    '[data-signout]',
  )
  if (!button) return
  button.setAttribute('aria-busy', 'true')
  try {
    await api.signOut()
  } catch {
    /* the cookie is cleared client-side on the next visit either way */
  }
  location.assign('/')
})

void (async () => {
  try {
    await run()
  } finally {
    void syncNav()
  }
})()
