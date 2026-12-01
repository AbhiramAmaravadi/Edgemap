# Security

This file records what Edgemap protects, what is already in place, and what comes next. Update it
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

### 4. Saved designs are untrusted input
`src/auth/persist.js` rebuilds every loaded design field by field from an allowlist (known sites,
sizes and DNS policies; numbers clamped to the slider ranges; the service name through
`cleanName()`). It never spreads raw objects, so unknown fields and `__proto__` tricks do nothing.
Tests: `tests/persist.test.js`. The same parser will handle imported files and share links (Step 3).

## Done (backend, v0.3: accounts and saved designs)

Spring Boot 4 + Spring Security 7 + PostgreSQL, in `backend/`. Each claim names the test that proves
it (`backend/src/test/...`). Run them with `./mvnw verify`.

### Passwords
- **Argon2id** with the OWASP baseline (19 MiB memory, 2 iterations, 1 lane, 16-byte salt).
  Hashes are upgraded automatically at login if these settings are raised later.
  Test: `SignupAndLoginTest.passwordIsStoredAsArgon2idHashOnly`.
- **NIST-style rules:** 12 to 128 characters, no composition rules. Common passwords, passwords
  containing your email name, and passwords with only a few distinct characters are rejected.
- **Breached-password check** against Have I Been Pwned with k-anonymity: only the first 5 hex
  characters of the SHA-1 hash leave the server, with response padding. If the API is down we fail
  open (and log it) rather than block sign-ups; the local list still applies.
  Tests: `PasswordPolicyTest`, `HibpBreachedPasswordCheckerTest`, `weakPasswordsAreRejectedWithoutBurningTheLink`.
- Passwords are never logged or returned. Request records override `toString()`.

### Sign-up, login and account enumeration
- **Email-first sign-up.** You enter only your email; the emailed link is where you choose a
  password. No account, and no password, exists until someone proves they own the address. This
  blocks *account pre-hijacking* (an attacker registers your email with their password first and
  waits for you to verify it). Test: `signupIsEmailFirstThenPasswordThenLogin`.
- **No enumeration.** Sign-up and "forgot password" answer identically whether or not the email is
  registered. If it is, the real owner gets a private "you already have an account" email instead.
  Login has a single error for "no such user" and "wrong password", and unknown emails go through
  the same Argon2 work, so timing doesn't tell either.
  Tests: `signupAnswerIsIdenticalForNewAndExistingEmails`, `loginFailureIsTheSameForUnknownEmailAndWrongPassword`,
  `loginFailureTakesSimilarTimeForUnknownEmailAndWrongPassword`, `forgotGivesTheSameAnswerForUnknownEmailsAndSendsNothing`.
- **Emails go out asynchronously**, so response time doesn't depend on whether an email was sent.

### Emailed links (sign-up and password reset)
- 256 random bits; only a **SHA-256 hash** is stored. Test: `tokensAreStoredHashed`.
- **Single use**, redeemed atomically (`DELETE ... RETURNING`). Sign-up links expire after 1 hour,
  reset links after 30 minutes, and a new link revokes older ones.
  Tests: `signupLinkWorksOnceAndExpires`, `onlyTheNewestResetLinkWorksAndItExpires`.
- The token is in the URL **fragment** (`/#reset=...`), which browsers never send to servers. So it
  stays out of server logs and `Referer` headers, and the frontend removes it from the address bar.
- A reset ends **every session** of the account. Test: `resetChangesPasswordAndLogsOutEverywhere`.

### Rate limiting (Bucket4j, in a bounded in-memory cache)

| Limit                              | Allowance          | Stops                                    |
| ---------------------------------- | ------------------ | ---------------------------------------- |
| Login attempts per IP              | 20 / 15 min        | one machine spraying many accounts       |
| Failed logins per account          | 10 / 15 min        | slow guessing from many IPs              |
| Emails per address                 | 3 / hour           | using us to flood someone's inbox        |
| Email-sending requests per IP      | 10 / hour          | mass sign-up/reset requests              |
| Link redemptions per IP            | 20 / 15 min        | token guessing                           |
| Current-password checks per user   | 5 / 15 min         | guessing via change-password/delete      |

Over the limit you get `429` with `Retry-After`. Tests: `repeatedFailuresForOneAccountAreRateLimited`,
`manyLoginsFromOneIpAreRateLimited`, `emailsToOneAddressAreRateLimited`, `currentPasswordChecksAreRateLimited`.
*Trade-off:* the per-account limit means an attacker can temporarily block logins to one account.
Per-IP limits and the short window keep that small.

### Sessions
- **Server-side sessions** in Postgres (Spring Session JDBC); the cookie holds only a random ID.
  Test: `sessionIsStoredServerSideAndCookieHoldsOnlyAnId`.
- Cookie: `__Host-netsim_session; HttpOnly; Secure; SameSite=Lax; Path=/`, with no Domain.
  Test: `sessionCookieIsHostOnlyHttpOnlySecureLax`.
- **New session ID on every login** (the old session is destroyed): defeats session fixation.
  Tests: `eachLoginGetsAFreshSessionId`, `plantedSessionIdIsNotKeptOnLogin`.
- **Logout deletes the session on the server**, so a copied cookie stops working.
  Test: `logoutKillsTheSessionOnTheServer`.
- **30-minute idle timeout and 12-hour absolute timeout.**
  Tests: `sessionIsStoredServerSideAndCookieHoldsOnlyAnId`, `sessionsEndAfterTheAbsoluteTimeoutEvenIfActive`.
- Changing your password logs out your other devices and rotates the current session ID.
  Test: `changePasswordNeedsCurrentPasswordAndEndsOtherSessions`.

### CSRF
- **Double-submit token** on every `POST`/`PUT`/`DELETE`, including login (against login CSRF).
  The cookie is `__Host-XSRF-TOKEN` (readable by our JS, `SameSite=Strict`). The `__Host-` prefix
  stops a sibling subdomain from planting its own token, which is the classic way around
  double-submit. The token rotates at login and logout. `SameSite=Lax` on the session cookie is a
  second layer. Tests: `stateChangingRequestsWithoutCsrfTokenAreRejected`,
  `csrfHeaderMustMatchThisBrowsersCookie`, `csrfTokenRotatesOnLogin`.

### Data access (no IDOR)
- The owner of a design always comes from the session, never from the URL or body, and **every SQL
  statement filters on `owner_id`**. There is no "load design by id" query at all.
  Tests: `userBCannotReadChangeOrDeleteUserAsDesigns`, `ownerCannotBeChosenByTheClient`.
- **Bounded input:** request bodies are capped at 128 KB before parsing, designs at 64 KB and 50 per
  user. Bean Validation is applied to every request body, and the database has `CHECK` constraints too.
  Tests: `designInputIsValidatedAndBounded`, `numberOfDesignsPerUserIsCapped`.
- **SQL:** `JdbcClient` with bound parameters only. No ORM magic, no string-built SQL.
  Test: `sqlInjectionInEmailIsJustAString`.

### Database least privilege
- Flyway migrates as the schema owner. The app connects as `netsim_app`, which can only
  `SELECT/INSERT/UPDATE/DELETE` rows: it can't create, alter or drop anything, or read Flyway's history.
  Test: `appDatabaseRoleCannotChangeTheSchema`.
- Credentials come from environment variables. `backend/.env` is git-ignored.

### Errors, headers and exposed endpoints
- Errors are problem+json with short user-facing messages; no stack traces, exception names or
  parser messages that could echo input. Test: `errorsAreGenericAndLeakNoInternals`.
- API responses send `Content-Security-Policy: default-src 'none'; frame-ancestors 'none'`,
  `X-Frame-Options: DENY`, `nosniff`, `Referrer-Policy: no-referrer` and `Cache-Control: no-store`
  (HSTS too, over HTTPS). Test: `responsesCarrySecurityHeaders`.
- Only `/actuator/health` is exposed (no details); everything outside `/api` is denied.
  Test: `unknownApiPathsAndActuatorInternalsAreClosed`.

### Audit log and privacy
- `audit_events` records sign-ups, logins, failures, rate-limit hits, resets, password changes and
  deletions with user id and IP only. No emails, passwords or tokens. Test: `auditLogRecordsEventsWithoutSecrets`.
- **GDPR:** download your data (`GET /api/me/export`) and delete your account (password required;
  removes designs and ends all sessions). Tests: `exportContainsMyAccountAndDesigns`, `deleteAccountRemovesEverything`.

### Production: only reachable through Vercel (`OriginGuardFilter`)
The browser talks to Vercel only; Vercel forwards `/api/*` to Render. Render's own address is public,
so without a guard anyone could call it directly and send a fake client IP to dodge rate limits.
- Vercel adds a secret `X-Origin-Secret` header to every forwarded request (a `set` transform in
  `frontend/vercel.json`, which replaces any value a visitor sends). The API rejects requests without
  it with 403, comparing in constant time. Only `GET /actuator/health` stays open for the host.
  Tests: `requestsThatSkipVercelAreRejected`, `directRequestsWithoutTheSecretAreRejected`,
  `healthCheckStaysOpenForTheHostButOnlyForGet`.
- Only after the secret checks out is a client-IP header trusted, and only if it holds a plain
  IPv4/IPv6 literal. Tomcat's own `X-Forwarded-*` handling is off.
  Tests: `rateLimitsCountEachVisitorNotTheProxy`, `forgedClientIpWithoutTheSecretGetsNowhere`,
  `junkInTheIpHeaderIsIgnored`.
- **Which header, and how we know.** Checked against the live Vercel → Render path with forged
  headers sent through the site (Nov 2026):

  | Header                   | Reaches the API? | A visitor's forged value…              |
  | ------------------------ | ---------------- | -------------------------------------- |
  | `X-Real-IP`              | no               | n/a                                    |
  | `X-Forwarded-For`        | yes              | **passes through** (forgeable)         |
  | `X-Vercel-Forwarded-For` | yes              | **passes through** (forgeable)         |
  | `True-Client-IP`         | yes              | n/a, always Vercel's own server        |
  | `Forwarded`              | yes              | replaced with `for=<visitor>` by Vercel |

  So production reads `Forwarded` (`application-prod.properties`), and strictly: one header, one
  element, one `for=`. Anything else is ignored, so a value that slips past Vercel can only put that
  request in the shared proxy bucket, never pick an address. Re-check after host changes with
  `NETSIM_ORIGIN_DEBUG_HEADERS=true`, which logs these headers.
  Tests: `productionReadsTheVisitorFromVercelsForwardedHeader`,
  `anythingOddInTheForwardedHeaderFallsBackToTheProxyAddress`, `forwardedAddressFormsAreUnderstood`.
- The `prod` profile (set in the Dockerfile) refuses to start without the secret, refuses secrets
  shorter than 32 characters, and forces real email (log mode would put working links in the host's
  logs). Tests: `productionRefusesToStartWithoutASecret`, `shortSecretsAreRefused`,
  `productionRefusesLogModeAndApiModeNeedsAKey`.
- Email goes out through the provider's HTTPS API. The API key is sent only in a header, never
  logged, and hidden from the settings' `toString()`; text in emails is escaped so it can't break
  out of the JSON request. Tests: `theApiKeyNeverShowsUpInToString`, `userTextCannotBreakOutOfTheJson`,
  `brevoGetsItsFormatAndTheKeyInTheApiKeyHeader`.
- Vercel's CDN caching is switched off for `/api`, so a logged-in response can never be served to
  someone else (the API also sends `Cache-Control: no-store`).
- The container runs as an unprivileged user (checked in CI) and `.env` is excluded from the image.

### Frontend side
- The session cookie is `HttpOnly`, so `src/auth/api.js` never sees it; it only copies the CSRF cookie
  into the header. All server text is shown with `textContent`. Passwords are cleared from the DOM
  after every submit. `connect-src 'self'` in the CSP still holds because the API is same-origin.
- Guest mode is unchanged and only contacts the backend to check for an existing session.

## Roadmap

- [x] Origin guard and real client IPs behind Vercel (see above).
- [ ] Deploy (runbook: `docs/DEPLOY.md`), then verify on the live site: direct Render requests get 403,
      and two visitors on different networks show different IPs in `audit_events`.
- [ ] OWASP ZAP baseline scan against staging; securityheaders.com and Mozilla Observatory on the live site.
- [ ] OWASP Dependency-Check in CI (Dependabot and `npm audit` already run, see `.github/`).
- [ ] Shared rate-limit storage (Postgres/Redis) before running more than one backend instance.
- [ ] Optional TOTP two-factor login with recovery codes.
- [ ] Delete old audit events after a retention period (e.g. 1 year).

## Reporting a vulnerability
Please **don't open a public issue**. Use GitHub's private reporting instead: the repository's
**Security** tab, then **Report a vulnerability**. You'll get a reply within 7 days. Please allow a
reasonable time for a fix before disclosing the problem publicly.

Only the latest version on `main` receives security fixes.
