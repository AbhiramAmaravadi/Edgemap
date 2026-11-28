# Security

This file records what NetSim protects, what is already in place, and what comes next. Update it
whenever a security-relevant change lands, because it is the honest version of "we're secure".

## What we protect

| Asset                     | Why it matters                                                     |
| ------------------------- | ------------------------------------------------------------------ |
| User passwords            | People reuse passwords, so a leak hurts them on other sites too.   |
| Session cookies           | Whoever holds one *is* that user.                                  |
| Email addresses           | Personal data (GDPR); also useful to spammers and phishers.        |
| Saved designs / progress  | Users' own work. Must only be readable and writable by its owner.  |

Likely attackers: automated credential-stuffing bots, people probing for XSS/IDOR bugs, and anyone
who gets a copy of the database (so stored secrets must be useless on their own).

## Done (frontend, v0.2)

### 1. XSS fixed (cross-site scripting)
**The bug:** in free play the service name was typed by the user and inserted into the page with
`innerHTML`. A name like `<img src=x onerror=alert(1)>` would run code. Once accounts exist, that
code could make requests as the logged-in user.

**The fix, in three layers (defence in depth):**
1. **Input allowlist:** `cleanName()` in `src/lib/escape.js` keeps only letters, digits, spaces and
   `. , & ' _ -`, max 40 characters (the input also has `maxlength="40"`).
2. **Output encoding:** every place that puts the brand name into HTML wraps it in `esc()`, which
   encodes `& < > " ' \``. Text that doesn't need HTML uses `textContent`.
3. **Content-Security-Policy:** `script-src 'self'` means the browser only runs our own script
   files. Inline `<script>` and `onerror=` handlers are blocked even if layers 1 and 2 ever miss
   something. Set as a `<meta>` tag at build time (`vite.config.js`) and as an HTTP header in
   production (`vercel.json`).

Tests: `tests/escape.test.js`. Manual check: type `<img src=x onerror=alert(1)>` as the free-play
name; it shows as plain text and no alert appears.

### 2. Security headers (`vercel.json`)
- `Content-Security-Policy` (as above, plus `frame-ancestors 'none'` against clickjacking)
- `Strict-Transport-Security`: HTTPS only, for 2 years
- `X-Content-Type-Options: nosniff`
- `Referrer-Policy: strict-origin-when-cross-origin`
- `Permissions-Policy`: camera, mic, location and payment are off

### 3. Code hygiene
- ESLint bans `eval`, `new Function` and string `setTimeout`.
- The test hook `window.NetSimUI` only exists in dev builds.
- Dependencies are pinned in `package-lock.json`. Run `npm audit` regularly.

### 4. Login form is honest
Until the backend exists, the form validates and then **sends nothing**. It says so on screen and
clears the password field. Guests see a banner that a refresh resets everything, and the browser
warns before they leave with unsaved work.

## Roadmap (backend: Spring Boot 3 + Spring Security + PostgreSQL)

Tick these off as we build them.

**Passwords and login**
- [ ] Hash with **Argon2id** (Spring Security `Argon2PasswordEncoder`). Never log or return passwords.
- [ ] Password rules: at least 12 characters, check against a breached-password list; no silly composition rules.
- [ ] The same generic error for "no such user" and "wrong password", with similar timing.
- [ ] Rate limiting per IP and per account (e.g. Bucket4j), plus a slowdown after repeated failures.
- [ ] Email verification and password reset with random, **hashed**, single-use tokens that expire in 15 to 30 minutes.
- [ ] Optional TOTP two-factor login, with recovery codes.

**Sessions**
- [ ] Server-side sessions (Spring Session JDBC), cookie `HttpOnly; Secure; SameSite=Lax`, new session ID on login.
- [ ] Logout clears the session on the server; idle and absolute timeouts.
- [ ] CSRF tokens on every state-changing request.
- [ ] Serve the API under the same site (Vercel rewrite `/api/* → Render`) so the cookie is first-party.

**Data access**
- [ ] Every query is scoped to the logged-in user (`WHERE owner_id = :me`), so no IDOR.
- [ ] Validate request bodies (Bean Validation), with size limits on saved designs.
- [ ] JPA / prepared statements only: no string-built SQL.
- [ ] DB user has least privilege; secrets come from environment variables, never from git.

**Operations**
- [ ] Audit log of security events (login, failed login, password change), with no secrets in it.
- [ ] Dependabot + `npm audit` + OWASP Dependency-Check in CI.
- [ ] OWASP ZAP baseline scan against staging.
- [ ] Account deletion and data export (GDPR).

## Reporting a problem
If you find a vulnerability, please email the maintainer rather than opening a public issue.
