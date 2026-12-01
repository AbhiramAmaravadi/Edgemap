# Edgemap
<img width="1443" height="841" alt="image" src="https://github.com/user-attachments/assets/0d05aa37-b129-42bf-9a0d-bd66baa211b4" />

**Design planet-scale infrastructure on a 3D globe and see every packet.**

Edgemap is an educational networking simulator. Place cloud regions, CDN edges and load balancers
anywhere on Earth, and watch latency, cost, capacity, uptime and failover update live for 200 real
cities. It's system design you can see.

## Features

### Three ways to learn
- **Challenges**: three realistic services, each with its own rules, hints and an auto-solution.

  | Challenge       | Type           | The catch                                                              |
  | --------------- | -------------- | ---------------------------------------------------------------------- |
  | **StreamFlix**  | Video streaming | Huge but cacheable files: CDN edges answer 90% of requests            |
  | **RideNow**     | Real-time      | Live GPS over WebSockets, nothing cacheable, EU data must stay in the EU, survive losing any region |
  | **RenderCloud** | GPU compute    | Bigger machines finish jobs faster; cheap-power regions cut the bill   |

- **Free play**: define your own service (web, data, real-time or compute), set the response size,
  cache hit rate, latency target and budget, and build anywhere policy allows.
- **Walkthrough**: follow a single request step by step through DNS, NAT, TCP, TLS, the load
  balancer and the server, with the OSI layer of each step.

### A real simulation
- Real AWS, Azure and Google Cloud regions, CDN PoPs, and colocation in most cities
- Scale out (more servers), scale up (bigger servers), load balancers, geo-DNS with TTL trade-offs
- Live checks: % of users within target, p95 latency, monthly cost, availability and downtime/year,
  stranded users, data residency, and the worst case if any one region dies
- **Outage tool**: knock a region offline and watch its users fail over
- City and server cards with latency breakdowns, traffic, network paths and failover views
- **Real-world policy**: sanctioned countries, mainland China (ICP licence, PIPL, the Great Firewall)
  and data-residency rules such as GDPR
- A built-in glossary of ⓘ explanations for every term

### Accounts (optional)
Guests can use everything without signing up. With an account, every design (free play and each
challenge) saves automatically and syncs across devices.

## Security

Accounts are built to a high standard, and **every claim below has a test** (see [docs/SECURITY.md](docs/SECURITY.md)):

- **Email-first sign-up**: no account exists until you prove you own the address (blocks account pre-hijacking)
- **Argon2id** password hashing, NIST-style password rules, and a breached-password check (Have I Been Pwned, k-anonymity)
- **No account enumeration**: identical responses and timing for known and unknown emails
- Single-use, hashed, short-lived email links (1 h sign-up, 30 min reset)
- Server-side sessions with `HttpOnly`/`Secure`/`__Host-` cookies, fresh ID on login, idle and absolute timeouts
- CSRF protection, rate limiting, no IDOR (every query is scoped to the session's user)
- Least-privilege database role, security audit log, GDPR export and account deletion
- Frontend: strict Content-Security-Policy, XSS-safe rendering, saved designs parsed as untrusted input

## Tech stack

| Layer    | Technology                                                                          |
| -------- | ----------------------------------------------------------------------------------- |
| Frontend | Vite, vanilla JavaScript (ES modules), [globe.gl](https://globe.gl)                 |
| Backend  | Java 21, Spring Boot 4, Spring Security 7, Spring Session JDBC, plain SQL (`JdbcClient`) |
| Database | PostgreSQL, Flyway migrations                                                       |
| Testing  | `node:test`, JUnit, Testcontainers (real PostgreSQL)                                |
| CI       | GitHub Actions, Dependabot                                                          |

The simulation runs entirely in the browser. The backend only stores accounts and saved designs.

## Getting started

### Frontend only (guest mode)

Requires **Node.js 20.19+** (22 LTS recommended).

```bash
cd frontend
npm install
npm run dev        # http://localhost:5173
```

### With accounts

Also requires **Java 21** and **Docker**. See [backend/README.md](backend/README.md) for details.

```bash
cd backend
cp .env.example .env       # then set both passwords in .env
docker compose up -d       # PostgreSQL on localhost:5433
./mvnw spring-boot:run     # API on localhost:8080 (PowerShell: .\mvnw spring-boot:run)
```

In development, emails aren't sent: sign-up and reset links are printed in the backend console.
Without the backend, the app still works in guest mode and says that accounts are unavailable.

## Tests and scripts

| Command (in `frontend/`) | What it does                                                    |
| ------------------------ | --------------------------------------------------------------- |
| `npm test`               | Unit tests: every challenge's auto-solution passes, XSS helpers, design parsing |
| `npm run lint`           | ESLint (also bans `eval`, `new Function` and similar)           |
| `npm run build`          | Production build into `dist/`, with the Content-Security-Policy |
| `npm run preview`        | Serve the production build at http://localhost:4173             |

| Command (in `backend/`)  | What it does                                                    |
| ------------------------ | --------------------------------------------------------------- |
| `./mvnw verify`          | Integration tests against a throwaway PostgreSQL (needs Docker) |

Run `npm run build && npm run preview` before deploying: the CSP is only added to production builds.

## Project layout

```
edgemap/
├── frontend/          Vite + vanilla JS + globe.gl
│   ├── src/
│   │   ├── engine/    simulation: world data, latency model, solver (no DOM, unit tested)
│   │   ├── learn/     request walkthrough
│   │   ├── ui/        globe, sidebars, cards, tooltips, glossary
│   │   ├── auth/      account screens, API client, autosave, safe design parsing
│   │   └── lib/       XSS helpers
│   ├── tests/         unit tests
│   └── vercel.json    production security headers
├── backend/           Spring Boot API: accounts, sessions, saved designs
├── .github/           CI and Dependabot
└── docs/              ARCHITECTURE.md, SECURITY.md
```

## Docs

- [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md): how the modules fit together
- [docs/DEPLOY.md](docs/DEPLOY.md): how the public site is set up
- [docs/SECURITY.md](docs/SECURITY.md): threat model, what's done (with tests) and the security roadmap
- [backend/README.md](backend/README.md): API reference and configuration
- [CHANGELOG.md](CHANGELOG.md): what changed in each version
- [THIRD_PARTY.md](THIRD_PARTY.md): libraries, services, data sources and credits

## Roadmap

- [ ] Deploy (Vercel frontend, Render API, Neon PostgreSQL, Brevo/Resend email): code ready, see [docs/DEPLOY.md](docs/DEPLOY.md)
- [ ] Optional two-factor login (TOTP with recovery codes)
- [ ] Share links and file import/export for designs
- [ ] OWASP ZAP scan and dependency checks in CI

## Contributing

Contributions are welcome, especially corrections to the model (with a source), teaching
exercises and accessibility improvements. See [CONTRIBUTING.md](CONTRIBUTING.md) and the
[Code of Conduct](CODE_OF_CONDUCT.md). Please report security problems privately, as described in
[docs/SECURITY.md](docs/SECURITY.md#reporting-a-vulnerability).

## License

[MIT](LICENSE) © 2026 Abhiram Amaravadi

Edgemap is an independent personal project, not affiliated with or endorsed by any cloud provider.
Its numbers come from a simplified educational model, not measurements of real networks.
