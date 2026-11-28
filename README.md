# NetSim

Design planet-scale infrastructure on a 3D globe and see every packet. NetSim is an educational
networking simulator: place cloud regions, CDN edges and load balancers, and watch the latency,
cost, traffic and failover for 200 real cities.

- **Challenges**: StreamFlix, RideNow and RenderCloud, each with fixed rules, hints and an auto-solution.
- **Free play**: your own service, your own rules, and servers wherever policy allows.
- **Walkthrough**: follow one request step by step (DNS, NAT, TCP, TLS, load balancer, server) with OSI layers.
- **Real-world policy**: sanctions, mainland China (ICP licence, PIPL, Great Firewall), data-residency notes.

## Project layout

```
netsim/
├── frontend/          Vite + vanilla JS (ES modules) + globe.gl
│   ├── src/
│   │   ├── engine/    simulation: world data, latency model, solver (no DOM, unit tested)
│   │   ├── learn/     request walkthrough (journey builder)
│   │   ├── ui/        globe, sidebars, cards, tooltips, glossary
│   │   ├── auth/      welcome screen, guest session (backend not wired yet)
│   │   └── lib/       escape.js: XSS helpers
│   ├── tests/         node:test unit tests
│   └── vercel.json    security headers for production
├── backend/           Spring Boot API (coming next)
└── docs/              ARCHITECTURE.md, SECURITY.md
```

## Run it locally

Requirements: **Node.js 20.19+** (22 LTS recommended) and VS Code.

```bash
cd frontend
npm install
npm run dev        # http://localhost:5173
```

Other scripts:

| Command           | What it does                                                       |
| ----------------- | ------------------------------------------------------------------ |
| `npm test`        | Unit tests: every challenge's auto-solution passes, XSS helpers   |
| `npm run lint`    | ESLint (also bans `eval`, `new Function` and similar)              |
| `npm run build`   | Production build into `dist/`, with the Content-Security-Policy    |
| `npm run preview` | Serve the production build locally (http://localhost:4173)         |

Run `npm run build && npm run preview` before deploying: the CSP is only added to production builds,
so this is where a CSP problem would show up.

## Accounts

Right now only **guest mode** works: nothing is saved, and a refresh resets everything (a banner
says so). The login and sign-up form validates input but sends nothing anywhere. The secure backend
is the next step; the plan is in [docs/SECURITY.md](docs/SECURITY.md).

## Docs

- [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md): how the modules fit together
- [docs/SECURITY.md](docs/SECURITY.md): threat model, what is done, and the security roadmap
