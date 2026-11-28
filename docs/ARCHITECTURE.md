# Architecture

## Big picture

```
Browser (Vercel)                         API (Render, planned)          Database (planned)
┌────────────────────────────┐   /api   ┌──────────────────────┐       ┌──────────────┐
│ Vite app (ES modules)      │ ───────► │ Spring Boot 3        │ ────► │ PostgreSQL   │
│ engine · learn · ui · auth │ cookies  │ Spring Security      │       │ users,       │
└────────────────────────────┘          └──────────────────────┘       │ designs      │
                                                                       └──────────────┘
```

Today only the browser part exists. The simulation runs entirely client-side; the backend will
store accounts and saved designs, not run the simulation.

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
| `auth/session.js`      | Who is using the app: anonymous, guest or user                         | state       |
| `auth/welcome.js`      | Welcome screen, login/sign-up form, guest banner                       | session     |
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

## Next: saving progress

`auth/session.js` is the single place that knows whether someone is a guest. Saving will add an
`api.js` (fetch with `credentials: 'include'` and the CSRF header) and a `designs` table keyed by
`owner_id`. The UI only calls `save()` and `load()`.
