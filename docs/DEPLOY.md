# Deploying Edgemap

This runbook sets up the public site. Every part runs on a free plan, and no domain is needed to
start.

| Part      | Host   | Address                                                              |
| --------- | ------ | -------------------------------------------------------------------- |
| Frontend  | Vercel | `https://edgemap.vercel.app` (or your own domain later)              |
| API       | Render | `https://edgemap-api.onrender.com`, reachable only through Vercel    |
| Database  | Neon   | PostgreSQL, TLS only                                                 |
| Email     | Brevo  | HTTPS API. Switch to Resend once you have a domain (section 6)       |

The browser only ever talks to the Vercel address. Vercel forwards `/api/*` to Render and adds a
secret header (`X-Origin-Secret`). The API rejects any request without it, so the Render address
is useless on its own. Because the site and the API share one origin, the `__Host-` cookies,
`SameSite=Lax` and the CSRF check work without any CORS setup. Details:
[SECURITY.md](SECURITY.md#production-only-reachable-through-vercel-originguardfilter).

Below, `SITE` means your Vercel address (e.g. `https://edgemap.vercel.app`) and `API` means your
Render address (e.g. `https://edgemap-api.onrender.com`).

## What the free plans mean

- **Render** stops the API after 15 minutes without traffic. The next request takes up to a
  minute while it starts. The sign-in screen shows "Waking up the server…" after 3 seconds, so
  people know to wait.
- **Render's free plan blocks outbound SMTP** (ports 25, 465 and 587). That's why production sends
  email through a provider's HTTPS API (`NETSIM_MAIL_MODE=api`) instead of SMTP.
- **Neon** pauses the database after 5 minutes idle and resumes in about a second. The free plan
  has 100 compute-hours a month. The production settings let it sleep: no idle connections, and
  expired sessions are cleaned up once an hour instead of every 10 minutes.
- **Brevo** allows 300 emails a day. Without your own domain, Brevo replaces a Gmail sender address
  with one on its own `brevosend.com` domain, because a Gmail address can't be authenticated.
  Emails still arrive, but may land in spam more often.

## Before you start

Create these and keep them in a password manager. Never paste them into a file in the repo.

1. **Origin secret**, 64 random hex characters. In PowerShell 7:
   `[Convert]::ToHexString([Security.Cryptography.RandomNumberGenerator]::GetBytes(32))`
   (or `openssl rand -hex 32`).
2. **App database password**: about 40 random letters and digits.
3. **A Gmail address for the project** (e.g. `edgemap.app@gmail.com`). Brevo needs a sender
   address it can verify, and replies to emails go there.

## 1. Database (Neon)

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

## 2. Email (Brevo)

1. Sign up at brevo.com (free plan).
2. **Senders, domains & dedicated IPs → Senders → Add a sender**: name `Edgemap`, email your
   project Gmail address. Brevo emails a code to that address; enter it to verify.
3. **SMTP & API → API keys → Generate a new API key**, named `edgemap-render`. Copy it into your
   password manager; Brevo shows it only once.
4. If Brevo asks you to activate transactional email for the account, fill in its short form.

## 3. API (Render)

1. **New → Web Service**, connect the GitHub repo.
   - Language: **Docker**
   - Root directory: `backend` (Dockerfile path `./Dockerfile`)
   - Region: the same as Neon
   - Instance type: **Free**
   - Name: `edgemap-api`
   - Health check path: `/actuator/health/readiness`
   - Auto-deploy: on commit to `main`, **after CI checks pass**
2. Environment variables (mark the passwords, keys and the secret as secret):

   | Variable               | Value                                                   |
   | ---------------------- | ------------------------------------------------------- |
   | `DB_URL`               | the JDBC URL from step 1                                |
   | `DB_APP_USER`          | `netsim_app`                                            |
   | `DB_APP_PASSWORD`      | the app password                                        |
   | `DB_MIGRATOR_USER`     | `neondb_owner`                                          |
   | `DB_MIGRATOR_PASSWORD` | its password (Neon **Roles** page → reset if needed)    |
   | `ORIGIN_SECRET`        | the secret from before you start                        |
   | `NETSIM_BASE_URL`      | `SITE`, e.g. `https://edgemap.vercel.app`               |
   | `NETSIM_MAIL_PROVIDER` | `brevo`                                                 |
   | `MAIL_API_KEY`         | the Brevo API key                                       |
   | `NETSIM_MAIL_FROM`     | `Edgemap <your-project-gmail-address>` (the verified sender) |

   `SPRING_PROFILES_ACTIVE=prod` is already set in the Dockerfile, and it makes the API send email
   through the HTTPS API. The `prod` profile refuses to start without `ORIGIN_SECRET` or
   `MAIL_API_KEY`, and refuses the development "log" mail mode, so a missing setting fails loudly
   instead of running insecurely.
3. Deploy and watch the log for `Successfully applied 2 migrations` and
   `Started NetsimApiApplication`.
4. Note the service URL (`API`).

Keep **one instance**. Rate limits are kept in memory per instance (see
[backend/README.md](../backend/README.md#deploying)).

## 4. Frontend (Vercel)

1. **Add New → Project**, import the repo.
   - Project name: `edgemap` (this sets the `edgemap.vercel.app` address, if it's free)
   - Root directory: `frontend`
   - Framework preset: **Vite** (build `npm run build`, output `dist`)
2. Environment variables, for **Production and Preview**:

   | Variable        | Value                                                  |
   | --------------- | ------------------------------------------------------ |
   | `API_ORIGIN`    | `API`, e.g. `https://edgemap-api.onrender.com` (no trailing slash) |
   | `ORIGIN_SECRET` | the same secret as on Render (mark as sensitive)       |

   `frontend/vercel.json` uses them to forward `/api/*` to Render, add the secret header and turn
   off caching for API responses.
3. Deploy. If the address isn't the one you set as `NETSIM_BASE_URL` on Render, update it there.
4. Turn on **Deployment Protection → Vercel Authentication** for Preview deployments only, so
   unfinished branches aren't public.

## 5. Check it

Run these after every infrastructure change (`curl.exe` in PowerShell).

```sh
# The API can't be reached directly…
curl -i API/api/auth/csrf                       # → 403
# …except Render's own health check
curl -i API/actuator/health                     # → 200 {"status":"UP"}
# Through the site it works, and sets the CSRF cookie
curl -i SITE/api/auth/csrf                      # → 200, Set-Cookie: __Host-XSRF-TOKEN
# API responses are never cached
curl -sI SITE/api/auth/csrf | grep -i x-vercel-cache   # → MISS or BYPASS, never HIT
```

In the browser:

- [ ] Sign up with a real address. The email arrives (check spam too) and the link opens `SITE`.
- [ ] Log in, save a design, reload the page: the design is still there.
- [ ] DevTools → Application → Cookies: `__Host-netsim_session` is `HttpOnly`, `Secure`,
      `SameSite=Lax`, with no Domain.
- [ ] Reset your password; other logged-in browsers are signed out.
- [ ] Rate limits count visitors, not Vercel: sign in from your phone on mobile data and from your
      laptop on Wi-Fi, then in the Neon SQL Editor run
      `SELECT at, event, ip FROM audit_events ORDER BY at DESC LIMIT 10;`.
      You should see two different public IPs, and neither should be a Vercel or Render address.
- [ ] [securityheaders.com](https://securityheaders.com) on `SITE`: grade A or better.
- [ ] Delete the test account from the account panel.

**If no email arrives:** open Render → **Logs** and search for `Brevo API returned HTTP`. The
message after it is Brevo's own explanation. The usual causes are a wrong key (401), a sender
address that isn't verified, or Brevo blocking an unknown IP address: in Brevo, open
**Security → Authorised IPs** and either add Render's outbound IP addresses (Render dashboard →
your service → **Connect → Outbound**) or turn the IP check off.

## 6. Later: your own domain and Resend

With a domain (free for the first year through the GitHub Student Developer Pack), emails come from
your own address and are much less likely to land in spam. No code changes are needed.

1. **Vercel → Settings → Domains → Add** your domain and create the DNS records it shows at your
   registrar. Let `www` redirect to the bare domain.
2. **Resend → Domains → Add domain** `mail.YOUR_DOMAIN`. A subdomain keeps the app's email
   reputation separate from any personal mail. Add the SPF, MX and DKIM records Resend shows, and
   wait for **Verified**.
3. Add a DMARC record, report-only at first, then `p=quarantine` and later `p=reject`:

   | Type | Name          | Value                                     |
   | ---- | ------------- | ----------------------------------------- |
   | TXT  | `_dmarc.mail` | `v=DMARC1; p=none; rua=mailto:YOUR_EMAIL` |

4. **Resend → API Keys → Create**: permission **Sending access**, domain `mail.YOUR_DOMAIN` only.
5. On Render, change `NETSIM_MAIL_PROVIDER=resend`, `MAIL_API_KEY=` the Resend key,
   `NETSIM_MAIL_FROM=Edgemap <no-reply@mail.YOUR_DOMAIN>` and `NETSIM_BASE_URL=https://YOUR_DOMAIN`.
6. Repeat the checks in section 5. In Gmail, **Show original** should now say `SPF: PASS`,
   `DKIM: PASS`, `DMARC: PASS`.

## 7. Keep it running

- **Optional wake-up ping.** To avoid the minute-long cold start, a free uptime monitor (for
  example UptimeRobot) can request `API/actuator/health/liveness` every 10 minutes. That check
  doesn't touch the database, so Neon still sleeps. One always-on service uses about 730 of
  Render's 750 free hours a month, so don't do this for a second service.
- **Rotating `ORIGIN_SECRET`.** The API accepts a comma-separated list. Set
  `ORIGIN_SECRET=old,new` on Render, then `new` on Vercel and redeploy, then `new` alone on Render.
  No request fails in between.
- **Rotating the email API key.** Create a new key, put it in Render's `MAIL_API_KEY`, redeploy,
  then delete the old key at the provider.
- **Database passwords.** Change them in Neon, then in Render, then redeploy.
- **Backups.** The free plan keeps a few hours of history for point-in-time restore. Before risky
  migrations, create a Neon branch as a snapshot.
- **Releases.** Tag what's deployed: `git tag -a v0.4.0 -m "First public deploy"` and
  `git push --tags`, and move the CHANGELOG's Unreleased section under that version.
