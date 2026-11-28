# NetSim backend (coming next)

This folder will hold the Spring Boot 3 API that adds accounts and saved progress. We build it
together, step by step, following the checklist in [../docs/SECURITY.md](../docs/SECURITY.md).

Planned stack: Java 21, Spring Boot 3, Spring Security, Spring Data JPA, PostgreSQL, Flyway
(database migrations), Spring Session JDBC, Bucket4j (rate limiting), and Testcontainers (tests
against a real Postgres).

Planned endpoints:

| Method | Path                    | Purpose                           |
| ------ | ----------------------- | --------------------------------- |
| POST   | `/api/auth/register`    | Create account (then verify email) |
| POST   | `/api/auth/login`       | Start a session                    |
| POST   | `/api/auth/logout`      | End the session                    |
| GET    | `/api/me`               | Who am I?                          |
| GET    | `/api/designs`          | My saved designs                   |
| PUT    | `/api/designs/{id}`     | Save a design (owner only)         |
| DELETE | `/api/designs/{id}`     | Delete a design (owner only)       |
