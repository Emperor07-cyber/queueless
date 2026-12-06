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

## Pages

| Path             | What it does                                                     |
| ---------------- | ---------------------------------------------------------------- |
| `/`              | Landing page with live venue waits and QR demo                   |
| `/register`      | Register a location and its first queue                          |
| `/q/:venue`      | Join a queue for one venue, track a ticket, mark a priority visit |
| `/t/:code`       | Live ticket: position, estimate and status                       |
| `/staff/:venue`  | Staff console: call next, priority, analytics, open/close, add queue |
| `/board/:venue`  | Full-screen display with now-serving codes and a join QR         |

Demo venues: `northgate-health`, `fable-hair`, `district-office`.

## API

| Endpoint                       | Purpose                                        |
| ------------------------------ | ---------------------------------------------- |
| `GET /api/venues`              | Venue summaries with live waits                |
| `POST /api/venues`             | Register a location and its first queue        |
| `GET /api/venues/:slug`        | Full queue state, including today's analytics  |
| `POST /api/venues/:slug/tickets` | Join a queue (`serviceId`, `name?`, `priority?`) |
| `GET /api/tickets/:code`       | Ticket position and estimate                   |
| `POST /api/services/:id/next`  | Call the next waiting ticket (priority first)  |
| `POST /api/tickets/:id/call`   | Call one specific ticket                       |
| `POST /api/tickets/:id/priority` | Mark or clear a priority visit               |
| `POST /api/tickets/:id/status` | `done`, `skipped` or `cancelled`               |
| `PATCH /api/services/:id`      | Update `avgMinutes` or `active`                |
| `POST /api/venues/:slug/services` | Add a queue to a venue                      |

## Features

| Feature | Where it lives |
| --- | --- |
| Business registration | `/register` → `POST /api/venues` creates a location plus its first queue and sends you to the new staff console. |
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

The staff console is intentionally open in this demo: there are no accounts, so
anyone with the staff URL can call tickets. Add Sign in with Freebuff before
putting real patient or customer names in it, and scope each venue to its staff.
