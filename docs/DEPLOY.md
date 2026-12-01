# Deploying Edgemap

This runbook sets up the public site. Every part runs on a free plan.

| Part      | Host   | Address                                    |
| --------- | ------ | ------------------------------------------ |
| Frontend  | Vercel | `https://YOUR_DOMAIN` (e.g. `edgemap.dev`) |
| API       | Render | `https://edgemap-api.onrender.com`, reachable only through Vercel |
| Database  | Neon   | PostgreSQL, TLS only                       |
| Email     | Resend | Sent from `no-reply@mail.YOUR_DOMAIN`      |

The browser only ever talks to `YOUR_DOMAIN`. Vercel forwards `/api/*` to Render and adds a
secret header (`X-Origin-Secret`). The API rejects any request without it, so the Render address
is useless on its own. Because the site and the API share one origin, the `__Host-` cookies,
`SameSite=Lax` and the CSRF check work without any CORS setup. Details:
[SECURITY.md](SECURITY.md#production-only-reachable-through-vercel-originguardfilter).

Replace `YOUR_DOMAIN` everywhere below with your domain.

## What the free plans mean

- **Render** stops the API after 15 minutes without traffic. The next request takes up to a
  minute while it starts. The sign-in screen shows "Waking up the server…" after 3 seconds, so
  people know to wait.
- **Neon** pauses the database after 5 minutes idle and resumes in about a second. The free plan
  has 100 compute-hours a month. The production settings let it sleep: no idle connections, and
  expired sessions are cleaned up once an hour instead of every 10 minutes.
- **Resend** allows 100 emails a day, 3,000 a month.

## Before you start

Generate two secrets and keep them in a password manager. Never paste them into a file in the repo.

```sh
openssl rand -hex 32   # ORIGIN_SECRET
openssl rand -hex 24   # app database password
```

(On Windows without OpenSSL: `[Convert]::ToHexString((1..32 | % { Get-Random -Max 256 }))` in
PowerShell 7 works, but a password manager's generator is better.)

## 1. Domain

1. Buy the domain from a registrar that charges the renewal price up front (Cloudflare Registrar,
   Porkbun or Namecheap). Turn on WHOIS privacy and two-factor login on the registrar account.
2. Keep DNS at the registrar for now. You will add records in steps 4 and 5.

## 2. Database (Neon)

1. Create a project in the region closest to where you'll run Render (for example AWS US East
   (Ohio) with Render's Ohio region). Postgres 18.
2. In **Databases**, create a database named `netsim`, owned by the default owner role
   (`neondb_owner`). That role is the **migrator**: Flyway uses it to create tables.
3. Create the **app role** in the **SQL Editor**, connected to `netsim`. Use SQL, not the Roles
   page: roles made on the Roles page get admin rights (`neon_superuser`), which defeats the point.

   ```sql
   CREATE ROLE netsim_app LOGIN PASSWORD 'the-app-password-from-before-you-start';
   ```

   The migrations then give it row access to their tables and nothing else.
4. In **Connect**, choose the `netsim` database and turn **Connection pooling off** (the direct
   host, without `-pooler`). Flyway needs a direct connection, and the app pools its own. Turn the
   connection string into JDBC form:

   ```
   jdbc:postgresql://ep-XXXX.us-east-2.aws.neon.tech/netsim?sslmode=verify-full&sslfactory=org.postgresql.ssl.DefaultJavaSSLFactory
   ```

   `verify-full` checks the server's certificate and name; the JDK's own trust store already
   trusts Neon's certificate authority.

## 3. API (Render)

1. **New → Web Service**, connect the GitHub repo.
   - Language: **Docker**
   - Root directory: `backend` (Dockerfile path `./Dockerfile`)
   - Region: the same as Neon
   - Instance type: **Free**
   - Name: `edgemap-api`
   - Health check path: `/actuator/health/readiness`
   - Auto-deploy: on commit to `main`, **after CI checks pass**
2. Environment variables (mark the passwords and the secret as secret):

   | Variable               | Value                                                   |
   | ---------------------- | ------------------------------------------------------- |
   | `DB_URL`               | the JDBC URL from step 2                                |
   | `DB_APP_USER`          | `netsim_app`                                            |
   | `DB_APP_PASSWORD`      | the app password                                        |
   | `DB_MIGRATOR_USER`     | `neondb_owner`                                          |
   | `DB_MIGRATOR_PASSWORD` | its password (Neon **Roles** page → reset if needed)    |
   | `ORIGIN_SECRET`        | the secret from before you start                        |
   | `NETSIM_BASE_URL`      | `https://YOUR_DOMAIN`                                   |
   | `NETSIM_MAIL_FROM`     | `Edgemap <no-reply@mail.YOUR_DOMAIN>`                   |
   | `SMTP_HOST`            | `smtp.resend.com`                                       |
   | `SMTP_PORT`            | `587`                                                   |
   | `SMTP_USER`            | `resend`                                                |
   | `SMTP_PASSWORD`        | the Resend API key (step 5)                             |

   `SPRING_PROFILES_ACTIVE=prod` is already set in the Dockerfile. The `prod` profile refuses to
   start without `ORIGIN_SECRET` and requires SMTP, so a missing variable fails loudly instead of
   running insecurely. If you deploy before step 5, the first deploy fails at startup until the
   SMTP variables are set; that's expected.
3. Deploy and watch the log for `Successfully applied 2 migrations` and `Started NetsimApiApplication`.
4. Note the service URL, e.g. `https://edgemap-api.onrender.com`.

Keep **one instance**. Rate limits are kept in memory per instance (see
[backend/README.md](../backend/README.md#deploying)).

## 4. Frontend (Vercel)

1. **Add New → Project**, import the repo.
   - Root directory: `frontend`
   - Framework preset: **Vite** (build `npm run build`, output `dist`)
2. Environment variables, for **Production and Preview**:

   | Variable        | Value                                                  |
   | --------------- | ------------------------------------------------------ |
   | `API_ORIGIN`    | `https://edgemap-api.onrender.com` (no trailing slash) |
   | `ORIGIN_SECRET` | the same secret as on Render (mark as sensitive)       |

   `frontend/vercel.json` uses them to forward `/api/*` to Render, add the secret header and turn
   off caching for API responses.
3. Deploy. Test the preview URL first (checks below), then add the domain:
   **Settings → Domains → Add `YOUR_DOMAIN`**, and create the DNS records Vercel shows at your
   registrar. Let `www.YOUR_DOMAIN` redirect to the bare domain.
4. Turn on **Deployment Protection → Vercel Authentication** for Preview deployments only, so
   unfinished branches aren't public.

## 5. Email (Resend)

1. **Domains → Add domain** `mail.YOUR_DOMAIN`. Using a subdomain keeps the reputation of mail sent
   from the app separate from any personal mail on the main domain.
2. Add the DNS records Resend shows (an MX and TXT record for SPF on `send.mail…`, and the DKIM
   TXT record) at your registrar. Wait until Resend says **Verified**.
3. Add a DMARC record for the subdomain. Start in report-only mode, then tighten after a week of
   clean reports:

   | Type | Name          | Value                                             |
   | ---- | ------------- | ------------------------------------------------- |
   | TXT  | `_dmarc.mail` | `v=DMARC1; p=none; rua=mailto:YOUR_EMAIL`         |

   Later: `p=quarantine`, then `p=reject`.
4. **API Keys → Create**: permission **Sending access**, domain `mail.YOUR_DOMAIN` only. Put the key
   in Render's `SMTP_PASSWORD` and redeploy.

## 6. Check it

Run these against the real domain after every infrastructure change.

```sh
# The API can't be reached directly…
curl -i https://edgemap-api.onrender.com/api/auth/csrf          # → 403
# …except Render's own health check
curl -i https://edgemap-api.onrender.com/actuator/health         # → 200 {"status":"UP"}
# Through the site it works, and sets the CSRF cookie
curl -i https://YOUR_DOMAIN/api/auth/csrf                         # → 200, Set-Cookie: __Host-XSRF-TOKEN
# API responses are never cached
curl -sI https://YOUR_DOMAIN/api/auth/csrf | grep -i x-vercel-cache   # → MISS or BYPASS, never HIT
```

In the browser:

- [ ] Sign up with a real address. The email arrives (not in spam) and the link opens your domain.
      In Gmail, **Show original** should say `SPF: PASS`, `DKIM: PASS`, `DMARC: PASS`.
- [ ] Log in, save a design, reload the page: the design is still there.
- [ ] DevTools → Application → Cookies: `__Host-netsim_session` is `HttpOnly`, `Secure`,
      `SameSite=Lax`, with no Domain.
- [ ] Reset your password; other logged-in browsers are signed out.
- [ ] Rate limits count visitors, not Vercel: sign in from your phone on mobile data and from your
      laptop on Wi-Fi, then in the Neon SQL Editor run
      `SELECT at, event, ip FROM audit_events ORDER BY at DESC LIMIT 10;`.
      You should see two different public IPs, and neither should be a Vercel or Render address.
- [ ] [securityheaders.com](https://securityheaders.com) on `YOUR_DOMAIN`: grade A or better.
- [ ] Delete the test account from the account panel.

## 7. Keep it running

- **Optional wake-up ping.** To avoid the minute-long cold start, a free uptime monitor (for
  example UptimeRobot) can request `https://edgemap-api.onrender.com/actuator/health/liveness`
  every 10 minutes. That check doesn't touch the database, so Neon still sleeps. One always-on
  service uses about 730 of Render's 750 free hours a month, so don't do this for a second service.
- **Rotating `ORIGIN_SECRET`.** The API accepts a comma-separated list. Set
  `ORIGIN_SECRET=old,new` on Render, then `new` on Vercel and redeploy, then `new` alone on Render.
  No request fails in between.
- **Database passwords.** Change them in Neon, then in Render, then redeploy.
- **Backups.** The free plan keeps a few hours of history for point-in-time restore. Before risky
  migrations, create a Neon branch as a snapshot.
- **Releases.** Tag what's deployed: `git tag -a v0.4.0 -m "First public deploy"` and
  `git push --tags`, and move the CHANGELOG's Unreleased section under that version.
