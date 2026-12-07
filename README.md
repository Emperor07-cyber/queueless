# QueueLess

Physical queue management for clinics, salons, government offices and service
centres. Visitors take a digital number, see a live wait estimate and can check
their place from anywhere. Staff call the next person, mark no-shows and tune
service times. A TV board shows the room what is being served.

## Run and check

```sh
bun install
bun run dev
bun run typecheck
bun run build
bun test
```

The development server runs the real Worker in workerd with a local D1 database,
created and seeded on the first request. Open the URL it prints.

`bun test` covers password hashing, the `401` / `403` ownership guards, and the
sign-in and sign-up throttles (limits, `429` + `Retry-After`, reset on sign-in
success, stale-row pruning) by driving the Worker's HTTP layer with a stubbed or
in-memory D1.

## Pages

| Path             | What it does                                                     |
| ---------------- | ---------------------------------------------------------------- |
| `/`              | Landing page with live venue waits and QR demo                   |
| `/signin`        | Staff sign-in and account creation                               |
| `/register`      | Register a location and its first queue (signed-in staff only)   |
| `/q/:venue`      | Join a queue for one venue, track a ticket, mark a priority visit |
| `/t/:code`       | Live ticket: position, estimate and status                       |
| `/staff/:venue`  | Staff console, only for the account that owns the venue         |
| `/board/:venue`  | Full-screen display with now-serving codes and a join QR         |

Demo venues: `northgate-health`, `fable-hair`, `district-office`.

## API

| Endpoint                       | Access            | Purpose                                        |
| ------------------------------ | ----------------- | ---------------------------------------------- |
| `GET /api/session`             | anyone            | Signed-in staff user and the locations they own |
| `POST /api/auth/signup`        | anyone            | Create a staff account and start a session     |
| `POST /api/auth/signin`        | anyone            | Start a session                                |
| `POST /api/auth/signout`       | anyone            | End the session                                |
| `GET /api/venues`              | anyone            | Venue summaries with live waits                |
| `POST /api/venues`             | signed-in staff   | Register a location and its first queue        |
| `GET /api/venues/:slug`        | anyone            | Full queue state, including today's analytics  |
| `POST /api/venues/:slug/tickets` | anyone          | Join a queue (`serviceId`, `name?`, `priority?`) |
| `GET /api/tickets/:code`       | anyone            | Ticket position and estimate                   |
| `POST /api/services/:id/next`  | venue owner       | Call the next waiting ticket (priority first)  |
| `POST /api/tickets/:id/call`   | venue owner       | Call one specific ticket                       |
| `POST /api/tickets/:id/priority` | venue owner     | Mark or clear a priority visit                 |
| `POST /api/tickets/:id/status` | venue owner       | `done`, `skipped` or `cancelled`               |
| `PATCH /api/services/:id`      | venue owner       | Update `avgMinutes` or `active`                |
| `POST /api/venues/:slug/services` | venue owner    | Add a queue to a venue                         |

## Features

| Feature | Where it lives |
| --- | --- |
| Business registration | `/register` (signed-in staff) → `POST /api/venues` creates a location plus its first queue owned by that account and sends you to the new staff console. |
| Queue creation | Staff console → “Add a queue”, or the first queue created at registration. Each queue gets its own ticket prefix. |
| Digital tickets | `POST /api/venues/:slug/tickets` issues a sequential, unique code per queue (`W-014`). |
| Live queue status | `/t/:code` polls every 5 s for position, people ahead and estimate; the venue page and TV board refresh on their own. |
| Next-customer calling | Staff “Call next” (`/api/services/:id/next`) or “Call” on a specific row; previous called ticket is marked served. |
| Waiting-time estimation | Estimate is position × the queue's average service minutes, shown on the venue page, ticket and board. |
| Queue analytics | Staff console “Today’s numbers” measures real wait (joined → called) and service time (called → done) per queue and for the venue. |
| Priority handling | Visitors can tick “Priority visit” when joining; staff can toggle any waiting ticket with the `!` button. Priority tickets are called first, FIFO within the priority band. |

## Storage

The Worker owns a D1 database bound as `DB`. Schema creation and demo seed data
run from `ensureSchema` on the first API request, so the app works locally with
no setup. All queries are parameterized in `src/worker/db.ts`.

`tickets` carries a `priority` flag; an older local database gets the column
added by a one-off `ALTER TABLE` inside `ensureSchema`. Analytics read only
`status = 'done'` tickets completed today, so estimates never contaminate the
measured averages.

## Staff accounts and venue scoping

Staff actions need an account. Accounts live in D1 (`users`, `sessions`), and
every venue stores the `owner_id` of the account that registered it. The staff
console, registration, and every mutating endpoint check that ownership, so the
URL alone grants nothing.

- Passwords are salted and stretched with PBKDF2-SHA256 (150,000 iterations);
only the derived hash is stored.
- Sessions are random 256-bit tokens in an `HttpOnly`, `SameSite=Lax` cookie,
marked `Secure` on HTTPS. The database stores only a SHA-256 digest of the
token, and sessions expire after 30 days.
- State-changing API calls reject a foreign `Origin`. Visitors still join and
track queues without an account; only staff actions are gated.
- Customer names are personal data: `GET /api/venues/:slug` returns them only to
the owning account. The public venue page and TV board receive ticket codes
only.

### Run it locally with auth

No extra configuration is needed — the same commands start the app with auth
enabled, because the Worker owns the database and the session cookie:

```sh
bun install
bun run dev
```

On first launch the seed creates one demo staff account and gives it the three
demo venues:

| Email | Password |
| --- | --- |
| `staff@queueless.test` | `queueless-demo` |

The sign-in page prints those credentials only when the Vite dev server is
running (`import.meta.env.DEV`); a production build renders no credential block
and the built bundle contains neither string. The account itself is still seeded
into the database, so delete it in any real environment.

Open `/signin`, sign in, then use the staff console at `/staff/northgate-health`.
Anonymous visits to a console or `/register` show a sign-in gate, and anonymous
API mutations answer `401`. A second account can be created from the same page;
it starts with no locations and gets `403` on the demo venues until it registers
its own.

Use this to remove the demo account and its access before real use (it only
owns the seeded venues):

```sh
npx wrangler d1 execute queueless --local \
  --command "DELETE FROM sessions WHERE user_id = 'u-demo-staff'; DELETE FROM users WHERE id = 'u-demo-staff'"
```

### Auth limits

- There is no email verification, password reset or two-factor flow yet.
- Sign-in allows 5 failed attempts per email and 20 per IP in a 15-minute
  window. Further attempts answer `429` with `Retry-After`, and a successful
  sign-in clears the counters for that email and IP.
- Sign-up allows 3 attempts per email and 5 per IP per hour. Successful
  sign-ups count toward the limit, so one address cannot create accounts in
  bulk, and no counter is cleared on success.
- Both limits live in `auth_attempts` (so they survive restarts). Expired rows
  are pruned per scope on every recorded attempt, so the table stays bounded.
- Staff accounts are not linked to an external identity provider, and the
  `owner_id` model supports one owner per venue (no roles or teammates).

## Design research (Kroma MCP)

`.mcp.json` registers [Kroma](https://kroma.surf) (`@kromamcp/server`) as a
stdio MCP server through `scripts/kroma-mcp.mjs`, so the design pass can pull
live UI references, gradients, textures and component code instead of guessing.

Kroma resolves every query through [Serper](https://serper.dev), so it needs one
key: **`SERPER_API_KEY`** (free, 2,500 credits). Nothing else is required — no
account or OAuth for Kroma itself.

Set it one of two ways:

```sh
# 1. project-local, git-ignored file (first line only)
printf '%s\n' 'your_serper_key' > .kroma.key

# 2. or the environment the MCP host inherits
export SERPER_API_KEY=your_serper_key
```

The launcher speaks MCP over stdin/stdout, so on its own it just waits for a
client. Start it to confirm it boots and finds the key:

```sh
bun run kroma:mcp
```

Hosts other than the one that reads `.mcp.json` can paste the same block:

```json
{
  "mcpServers": {
    "kroma": {
      "command": "node",
      "args": ["./scripts/kroma-mcp.mjs"]
    }
  }
}
```

## Before real use

The staff console and registration now require a staff account, and each venue
is scoped to the account that registered it. Still missing before real use:
email verification, password reset, per-account rate limiting and audit logs.
Change or remove the seeded demo account (`staff@queueless.test`) and give real
venues their own accounts.
