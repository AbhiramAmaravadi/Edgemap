# Architecture

## Big picture

```
Browser (Vercel)                         API (Render)                   Database
┌────────────────────────────┐   /api   ┌──────────────────────┐       ┌──────────────┐
│ Vite app (ES modules)      │ ───────► │ Spring Boot 4        │ ────► │ PostgreSQL   │
│ engine · learn · ui · auth │ cookies  │ Spring Security      │       │ users,       │
└────────────────────────────┘          └──────────────────────┘       │ designs      │
                                                                       └──────────────┘
```

The simulation runs entirely client-side. The backend stores accounts and saved designs; it never
runs the simulation. Guests never need it.

## Frontend modules (`frontend/src`)

| Folder / file          | Responsibility                                                         | Depends on  |
| ---------------------- | ---------------------------------------------------------------------- | ----------- |
| `engine/world.js`      | Static data: 200 cities, 76 sites, zones, sanctions, data laws         | nothing     |
| `engine/netsim.js`     | Latency model, capacity, cost, availability, `evaluate`, `solve`, `hint` | world.js  |
| `learn/journey.js`     | Builds the step-by-step request walkthrough                            | engine, lib |
| `lib/escape.js`        | `esc()` output encoding and `cleanName()` input allowlist              | nothing     |
| `ui/state.js`          | App state (mode, designs, selection) and shared helpers                | engine      |
| `ui/globe.js`          | globe.gl setup and layers (points, arcs, rings, labels)                | state       |
| `ui/modes.js`          | Switching between challenge/free play and map/walkthrough views        | ui/*        |
| `ui/sidebar-*.js`      | Left panel for each mode                                               | state       |
| `ui/build.js`          | Place/scale/remove regions and edges                                   | state       |
| `ui/status.js`         | KPI bar and the checks list                                            | engine      |
| `ui/cards/*.js`        | City and server detail cards with tabs                                 | engine      |
| `ui/walkthrough.js`    | Walkthrough view and playback                                          | learn       |
| `ui/glossary.js`, `ui/tooltip.js` | The ⓘ explanations                                           | nothing     |
| `auth/api.js`          | The only code that calls the backend (`/api`, CSRF header, errors)      | nothing     |
| `auth/session.js`      | Who is using the app: anonymous, guest or user; account actions        | api, sync   |
| `auth/persist.js`      | Design ⇄ JSON; parses saved data as untrusted input (unit tested)      | engine, lib |
| `auth/sync.js`         | Loads a user's designs at login, autosaves changed slots               | api, persist, state |
| `auth/welcome.js`      | Welcome, sign-up/reset link pages, account panel, guest/user bars      | session, sync |
| `main.js`              | Entry point that wires it all together                                 | everything  |

Rules worth keeping:
- **`engine/` never touches the DOM.** That is what makes it unit-testable in Node.
- **User-controlled text never goes into `innerHTML` unescaped.** Use `esc()` or `textContent`.
- **No inline scripts or `on*=""` attributes** in HTML, or the CSP will block them.

## Data flow

1. The user changes something (adds a region, moves a slider).
2. The UI updates `state` and calls `update()` in `ui/status.js`.
3. `update()` runs `N.evaluate(scenario, design, dns)`, which simulates every city.
4. The result is cached as `S.lastEval`; the globe layers, KPIs and open cards re-render from it.

## Saving progress

The UI doesn't know about saving. `ui/map.js` calls `designChanged()` (in `ui/state.js`) after every
update; `auth/sync.js` listens, and for logged-in users it uploads the slots whose JSON changed
(`PUT /api/designs/{slot}`, debounced). Slots are `custom` (free play, including its settings) and
one per challenge. Custom free-play sites are stored by coordinates and recreated on load, because
their ids only exist in memory.

## Backend (`backend/src/main/java/dev/netsim/api`)

| Package    | Responsibility                                                                      |
| ---------- | ----------------------------------------------------------------------------------- |
| `config`   | `SecurityConfig` (all access rules, CSRF, headers, Argon2id), session cookie, timeouts |
| `auth`     | Sign-up/login/reset (`AuthService`), sessions, one-time tokens, rate limits, password policy |
| `account`  | `/api/me`: who am I, change password, export, delete                                |
| `design`   | `/api/designs`: saved designs, always scoped to the session's user                  |
| `user`     | `users` table (plain SQL via `JdbcClient`)                                          |
| `mail`     | Account emails (async), SMTP or console in dev                                      |
| `audit`    | Security event log                                                                  |
| `web`      | Error format (problem+json), request size limit, client IP                          |

Schema changes are Flyway migrations in `src/main/resources/db/migration`. The app connects as a
role that can only read and write rows; Flyway runs as the schema owner.
