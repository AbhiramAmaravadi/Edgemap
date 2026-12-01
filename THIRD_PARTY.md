# Third-party software and data

## Frontend

| What                                                     | Used for                      | License                   |
| -------------------------------------------------------- | ----------------------------- | ------------------------- |
| [globe.gl](https://github.com/vasturiano/globe.gl)       | 3D globe                      | MIT                       |
| [three-globe](https://github.com/vasturiano/three-globe) | globe layers (via globe.gl)   | MIT                       |
| [three.js](https://threejs.org)                          | WebGL rendering (via globe.gl) | MIT                      |
| Space Grotesk, JetBrains Mono (Google Fonts)             | typography                    | SIL Open Font License 1.1 |

## Backend

| What                                                     | Used for                             | License     |
| -------------------------------------------------------- | ------------------------------------ | ----------- |
| [Spring Boot](https://spring.io/projects/spring-boot), Spring Security, Spring Session | web framework, auth, sessions | Apache-2.0 |
| [Flyway](https://github.com/flyway/flyway) (community)  | database migrations                  | Apache-2.0  |
| [PostgreSQL JDBC driver](https://jdbc.postgresql.org)    | database access                      | BSD-2-Clause |
| [Bouncy Castle](https://www.bouncycastle.org)            | Argon2id password hashing            | MIT-style (Bouncy Castle License) |
| [Bucket4j](https://github.com/bucket4j/bucket4j)         | rate limiting                        | Apache-2.0  |
| [Caffeine](https://github.com/ben-manes/caffeine)        | in-memory cache for rate-limit buckets | Apache-2.0 |
| [Testcontainers](https://testcontainers.com) (tests only) | real PostgreSQL in tests            | MIT         |

## Services

| What                                                     | Used for                                     |
| -------------------------------------------------------- | -------------------------------------------- |
| [Have I Been Pwned: Pwned Passwords](https://haveibeenpwned.com/Passwords) | breached-password check at sign-up. Only the first 5 characters of the password's SHA-1 hash are sent (k-anonymity). |
| [Brevo](https://www.brevo.com) or [Resend](https://resend.com) | sending account emails (sign-up and reset links) through their HTTPS API |
| [Vercel](https://vercel.com), [Render](https://render.com), [Neon](https://neon.tech) | hosting the public deployment: frontend, API and PostgreSQL |

## Data and images

| What                                                     | Status |
| -------------------------------------------------------- | ------ |
| Earth, bump and sky textures (`frontend/src/assets/`)    | **TODO: confirm source.** Believed to be derived from NASA Blue Marble imagery (public domain). Confirm and credit, or replace with NASA originals. |
| City coordinates and populations                         | Factual data. **TODO: list sources.** |
| Cloud region locations                                   | Factual data from each provider's public region list. **TODO: list sources.** |
| `backend/src/main/resources/common-passwords.txt`        | Short offline fallback list of very common passwords. **TODO: note its source.** |

## Trademarks

Cloud provider and company names appear only to describe real-world regions. Edgemap is not
affiliated with, sponsored by or endorsed by any of them. Challenge companies (StreamFlix, RideNow,
RenderCloud) are fictional.
