-- NetSim schema v1: accounts, one-time tokens, saved designs and the security audit log.
--
-- Least privilege: Flyway runs these migrations as the schema owner, but the application connects
-- as ${appRole}, which may only read and write rows. It cannot create, alter or drop anything.
-- The grant below applies to every table and sequence this owner creates from now on.
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO ${appRole};
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT USAGE, SELECT ON SEQUENCES TO ${appRole};

CREATE TABLE users (
    id                 UUID PRIMARY KEY,
    email              VARCHAR(254) NOT NULL,              -- stored trimmed and lower-cased
    password_hash      VARCHAR(255) NOT NULL,              -- Argon2id, PHC string format; never the password
    created_at         TIMESTAMPTZ  NOT NULL DEFAULT now(),  -- a row only exists once the email is proven
    password_changed_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT users_email_lowercase CHECK (email = lower(email))
);
CREATE UNIQUE INDEX users_email_uq ON users (email);

-- Emailed links: SIGNUP (prove you own the address, then choose a password) and RESET_PASSWORD.
-- Only a SHA-256 hash of each token is stored, so a copy of this table cannot be used to create or
-- take over anyone's account. A SIGNUP token belongs to an email (there is no user yet); a reset
-- token belongs to a user.
CREATE TABLE one_time_tokens (
    token_hash  CHAR(64)     PRIMARY KEY,                   -- hex SHA-256 of the random token
    purpose     VARCHAR(20)  NOT NULL,
    email       VARCHAR(254),
    user_id     UUID         REFERENCES users (id) ON DELETE CASCADE,
    expires_at  TIMESTAMPTZ  NOT NULL,
    created_at  TIMESTAMPTZ  NOT NULL DEFAULT now(),
    CONSTRAINT one_time_tokens_owner CHECK (
        (purpose = 'SIGNUP'         AND email IS NOT NULL AND user_id IS NULL) OR
        (purpose = 'RESET_PASSWORD' AND user_id IS NOT NULL AND email IS NULL))
);
CREATE INDEX one_time_tokens_email_idx ON one_time_tokens (email) WHERE email IS NOT NULL;
CREATE INDEX one_time_tokens_user_idx ON one_time_tokens (user_id) WHERE user_id IS NOT NULL;
CREATE INDEX one_time_tokens_expiry_idx ON one_time_tokens (expires_at);

-- Saved designs. Each user has named slots (one per challenge plus free play). Every query on this
-- table includes owner_id, and (owner_id, slot) is the key, so one user cannot address another
-- user's rows at all.
CREATE TABLE designs (
    owner_id    UUID        NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    slot        VARCHAR(40) NOT NULL CHECK (slot ~ '^[a-z0-9-]{1,40}$'),
    data        JSONB       NOT NULL CHECK (jsonb_typeof(data) = 'object'),
    updated_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (owner_id, slot)
);

-- Security audit log. Never holds passwords, tokens or session IDs. Failed logins for unknown
-- emails are recorded without the email, so the log cannot be mined for addresses.
CREATE TABLE audit_events (
    id          BIGSERIAL   PRIMARY KEY,
    at          TIMESTAMPTZ NOT NULL DEFAULT now(),
    event       VARCHAR(40) NOT NULL,
    user_id     UUID,                                      -- no FK: the trail outlives deleted accounts
    ip          VARCHAR(45)
);
CREATE INDEX audit_events_user_idx ON audit_events (user_id, at);
