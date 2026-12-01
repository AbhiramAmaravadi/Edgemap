# Contributing to Edgemap

Thanks for helping. Edgemap is an educational tool, so two things matter most: the model must be
**correct**, and the code must be **understandable** by someone learning.

## Getting started

**Frontend only** (enough for most changes; the app runs in guest mode):

```bash
git clone https://github.com/AbhiramAmaravadi/edgemap.git
cd edgemap/frontend
npm install
npm run dev          # http://localhost:5173
```

**With accounts** (needs Java 21 and Docker):

```bash
cd backend
cp .env.example .env       # then set both passwords in .env
docker compose up -d       # PostgreSQL on localhost:5433
./mvnw spring-boot:run     # API on localhost:8080 (PowerShell: .\mvnw spring-boot:run)
```

In development, emails aren't sent: sign-up and reset links are printed in the backend console.

## Before opening a pull request

```bash
cd frontend && npm run lint && npm test && npm run build
cd ../backend && ./mvnw verify      # if you changed the backend (needs Docker)
```

CI runs the same checks on every pull request.

## Ways to help

- **Model accuracy:** if a number or fact looks wrong, open a *Model accuracy* issue with a source.
- **Teaching material:** exercises, scenarios and explanations are as valuable as code.
- **Accessibility:** keyboard navigation, screen-reader support, contrast.
- Issues labelled `good first issue` are small and well-scoped.

## Pull requests

- Keep each pull request to one change, and explain *why* in the description.
- Write commit messages in the imperative: "Add link-state routing mode", not "added stuff".
- Add or update tests: engine changes in `frontend/tests/`, API changes in `backend/src/test/`.
- Changes to the simulation model need a source in the pull request or a code comment.

## Code rules

These protect users, so pull requests that break them won't be merged:

**Frontend**
- `engine/` never touches the DOM.
- User-controlled text never goes into `innerHTML` unescaped: use `textContent` or `esc()`.
- No inline scripts, `on*=""` attributes, `eval` or `new Function`. The Content-Security-Policy blocks them anyway.
- Data loaded from the server or a file is untrusted: parse and validate it before use.

**Backend**
- Every query that reads or changes user data is scoped to the logged-in user, with a test proving another user is refused.
- SQL uses bound parameters only, never string concatenation.
- Schema changes are new Flyway migrations. Never edit a migration that has already been released.
- Never log passwords, tokens, session IDs or full email addresses.
- Security changes update `docs/SECURITY.md`, including the test that proves the claim.

**Everywhere**
- No secrets in the repo. Configuration comes from environment variables (`backend/.env` is git-ignored).
- New dependencies need a reason in the pull request description.

See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) for how the code is organised.

## Security issues

Please don't report vulnerabilities in public issues. See [docs/SECURITY.md](docs/SECURITY.md#reporting-a-vulnerability).

## Code of conduct

By taking part you agree to follow the [Code of Conduct](CODE_OF_CONDUCT.md).

## License

By contributing, you agree that your contributions are licensed under the [MIT License](LICENSE).
