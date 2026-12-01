# Changelog

All notable changes are listed here. Versions follow [Semantic Versioning](https://semver.org).

## [Unreleased]
### Added
- Contributing guide, code of conduct, third-party credits, issue and pull-request templates.
- Production setup: Dockerfile (non-root, built in CI), `prod` profile, Vercel routing for `/api`.
- Origin guard: in production the API only answers requests forwarded by Vercel, and rate limits
  use the visitor's IP from Vercel instead of the proxy's.
- "Waking up the server…" notice when the API takes more than 3 seconds to answer.
- Email through Brevo's or Resend's HTTPS API (`NETSIM_MAIL_MODE=api`), the production default,
  because Render's free plan blocks outbound SMTP.
- Configurable client-IP header for the origin guard, plus a temporary debug switch that logs the
  candidate headers.
- Deploy runbook (`docs/DEPLOY.md`).
### Fixed
- Behind Vercel every visitor looked like the same address (`::1`), so rate limits were shared by
  everyone. Production now reads Vercel's `Forwarded` header; tests against the live site showed
  `X-Forwarded-For` and `X-Vercel-Forwarded-For` can be forged through Vercel.
- "a Edgemap account" → "an Edgemap account" in emails.
- Removed two dead assignments flagged by ESLint 10.

## [0.3.0] - 2026-11-29
### Added
- Accounts: Spring Boot 4 API with PostgreSQL, Flyway migrations and Spring Session.
- Email-first sign-up: no account exists until the address is verified.
- Argon2id password hashing, a 12-character minimum, and checks against common and breached passwords.
- Server sessions in `__Host-` cookies (HttpOnly, Secure, SameSite=Lax), idle and absolute timeouts.
- CSRF protection on every state-changing request, including login.
- Rate limiting per IP, account and email address; generic login errors with equal timing.
- Single-use, hashed, short-lived sign-up and reset links; a password reset logs out every device.
- Saved designs, accessible only to their owner; autosave per challenge and free play.
- Account panel: change password, download your data, delete your account.
- Least-privilege database roles (separate migration and app users).
- Backend CI with integration tests against a real PostgreSQL.
### Changed
- Renamed the project from NetSim to Edgemap.

## [0.2.0] - 2026-11-28
### Security
- Fixed XSS in the free-play service name (input allowlist, output encoding, Content-Security-Policy).
- Added security headers for production (HSTS, nosniff, Referrer-Policy, Permissions-Policy, frame-ancestors).
### Added
- Welcome screen with guest mode and a "refresh resets everything" banner.
- Unit tests, ESLint, architecture and security docs.
### Changed
- Split the single-file app into a Vite project with ES modules.

## [0.1.0]
- First version: challenges, free play, request walkthrough, city and server cards, glossary.
