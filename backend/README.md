# Edgemap API (backend)

Accounts and saved designs for Edgemap. The simulation itself still runs entirely in the browser; the
backend only stores who you are and what you built. Guests never touch it.

Stack: Java 21, Spring Boot 4, Spring Security 7, Spring Session JDBC, PostgreSQL, Flyway, plain SQL
via `JdbcClient` (no ORM, so every query can be read and audited), Argon2id (BouncyCastle), Bucket4j,
and Testcontainers for tests against a real Postgres.

The security design, and the test that proves each claim, are in [../docs/SECURITY.md](../docs/SECURITY.md).

## Run it locally

Requirements: Java 21 and Docker (Docker Desktop on Windows/macOS).

```bash
cd backend
cp .env.example .env            # then change both passwords in .env
docker compose up -d            # PostgreSQL 18 on localhost:5433
./mvnw spring-boot:run          # Windows PowerShell: .\mvnw spring-boot:run
```

`spring-boot:run` uses the **dev profile** automatically (set in `pom.xml`); the startup log says
`The following 1 profile is active: "dev"`. The packaged jar used in production does not.

Then start the frontend (`cd frontend && npm run dev`). Vite forwards `/api` to `localhost:8080`.

In the **dev profile**, emails aren't sent. They're printed in the backend console, so you can click
the sign-up and reset links from there. The dev profile also drops the `Secure` flag and the
`__Host-` cookie prefix, because `http://localhost` isn't HTTPS. Production keeps both.

## Tests

```bash
./mvnw verify      # needs Docker running: starts a throwaway PostgreSQL container
```

The integration tests connect as the least-privilege `netsim_app` role, exactly like production.

| Test class                     | What it proves                                                                  |
| ------------------------------ | ------------------------------------------------------------------------------- |
| `SignupAndLoginTest`           | Email-first sign-up, Argon2id storage, no account enumeration, timing, rate limits, audit log |
| `SessionAndCsrfTest`           | Cookie flags, fresh session ID on login, server-side logout, timeouts, CSRF     |
| `PasswordResetAndAccountTest`  | Reset links (single use, expiry, newest only), logout everywhere, change password, export, delete |
| `DesignAccessTest`             | User B can't read, change or delete user A's designs; size and count limits     |
| `HardeningTest`                | Security headers, generic errors, closed actuator, DB role can't change the schema |
| `PasswordPolicyTest`, `HibpBreachedPasswordCheckerTest` | Password rules and the k-anonymity breach check (unit tests) |

## API

All bodies are JSON. Errors are `application/problem+json` with a user-safe `detail` and a
machine-readable `code`. Every `POST`/`PUT`/`DELETE` needs the `X-XSRF-TOKEN` header (see SECURITY.md).

| Method | Path                           | Auth | Purpose                                                    |
| ------ | ------------------------------ | ---- | ---------------------------------------------------------- |
| GET    | `/api/auth/csrf`               |      | Sets the CSRF cookie                                        |
| POST   | `/api/auth/signup`             |      | `{email}`: emails a link to finish sign-up (always 202)     |
| POST   | `/api/auth/signup/complete`    |      | `{token, password}`: creates the account                    |
| POST   | `/api/auth/login`              |      | `{email, password}`: starts a session                       |
| POST   | `/api/auth/logout`             |      | Ends the session on the server                              |
| POST   | `/api/auth/password/forgot`    |      | `{email}`: emails a reset link if the account exists (always 202) |
| POST   | `/api/auth/password/reset`     |      | `{token, password}`: sets the password, logs out everywhere |
| GET    | `/api/me`                      | ✔    | `{email, createdAt}`                                        |
| POST   | `/api/me/password`             | ✔    | `{currentPassword, newPassword}`, logs out other devices    |
| GET    | `/api/me/export`               | ✔    | Everything stored about you, as a JSON download             |
| DELETE | `/api/me`                      | ✔    | `{password}`: deletes the account and all designs           |
| GET    | `/api/designs`                 | ✔    | Your saved designs                                          |
| GET    | `/api/designs/{slot}`          | ✔    | One design (`custom` or a challenge id)                     |
| PUT    | `/api/designs/{slot}`          | ✔    | `{data: {...}}`: save, max 64 KB, max 50 per user           |
| DELETE | `/api/designs/{slot}`          | ✔    | Delete one design                                           |
| GET    | `/actuator/health`             |      | Health check for the host (no details)                     |

## Configuration

Everything secret comes from environment variables. Nothing sensitive is in git.

| Variable                         | Meaning                                                                    |
| -------------------------------- | -------------------------------------------------------------------------- |
| `DB_URL`                         | JDBC URL, e.g. `jdbc:postgresql://host:5432/netsim`                         |
| `DB_APP_USER` / `DB_APP_PASSWORD` | Role the app connects as: may only read and write rows                    |
| `DB_MIGRATOR_USER` / `DB_MIGRATOR_PASSWORD` | Schema owner, used only by Flyway at startup                    |
| `NETSIM_BASE_URL`                | Public URL of the frontend, used in email links                             |
| `NETSIM_MAIL_MODE`               | `api` (HTTPS email API; production default), `smtp` (default elsewhere) or `log` (development only: prints links to the log) |
| `NETSIM_MAIL_FROM`               | Sender, e.g. `Edgemap <no-reply@example.com>`                               |
| `NETSIM_MAIL_PROVIDER`, `MAIL_API_KEY` | `api` mode: `brevo` or `resend`, and that provider's API key          |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASSWORD` | `smtp` mode: outgoing mail server (STARTTLS required) |
| `NETSIM_BREACH_CHECK`            | `true` (default) checks new passwords against Have I Been Pwned            |
| `ORIGIN_SECRET`                  | Production: the secret Vercel adds to forwarded requests (`openssl rand -hex 32`) |
| `NETSIM_ORIGIN_CLIENT_IP_HEADER` | Production: header with the visitor's IP, trusted only after the secret matches (`Forwarded` in production, `X-Real-IP` elsewhere). Normally leave unset |
| `NETSIM_ORIGIN_DEBUG_HEADERS` | `true` logs the client-IP headers of verified requests, to check the setting above. Logs IPs, so turn it off afterwards |
| `PORT`                           | Production: port to listen on (set by Render)                               |

In production the database needs the app role created once by an admin, for example
`CREATE ROLE netsim_app LOGIN PASSWORD '...'`. The Flyway migrations then grant it row access to
every table they create.

## Deploying

Production runs the `Dockerfile` in this folder (prod profile) on Render, behind a Vercel rewrite,
with the database on Neon. The step-by-step runbook is [../docs/DEPLOY.md](../docs/DEPLOY.md).

Production-only settings live in `src/main/resources/application-prod.properties`:

- **Origin guard:** requests must carry Vercel's `X-Origin-Secret` header (`ORIGIN_SECRET`, at
  least 32 characters). The app won't start without it. The client IP for rate limiting comes from
  Vercel's `Forwarded` header, trusted only after the secret matches (the other IP headers can be
  forged through Vercel; see docs/SECURITY.md). See `web/OriginGuardFilter.java`.
- **Email:** sent through Brevo's or Resend's HTTPS API (`mail/HttpApiMailer.java`), because Render's
  free plan blocks outbound SMTP. The app refuses to start without `MAIL_API_KEY`, and refuses the
  `log` mode, which would put working sign-in links in the host's logs.
- **Database:** a pool of at most 5 connections and none kept open while idle, so Neon's free
  compute can sleep.
- **One instance:** rate-limit buckets live in memory. Running more than one instance needs shared
  storage first (Bucket4j supports Postgres and Redis).
