## What does this change?

## Why?

## Checklist
- [ ] Frontend: `npm run lint`, `npm test` and `npm run build` pass
- [ ] Backend (if touched): `./mvnw verify` passes
- [ ] User-controlled text is shown with `textContent` or escaped with `esc()`
- [ ] New API endpoints check ownership and have a test proving another user is refused
- [ ] Database changes are a new Flyway migration (never edit an old one)
- [ ] No secrets, keys or personal data in the diff
- [ ] Model changes include a source (textbook, RFC, paper, provider docs)
- [ ] Docs updated if behaviour changed (including `docs/SECURITY.md` for security changes)
