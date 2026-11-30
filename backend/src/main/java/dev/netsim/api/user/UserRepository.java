package dev.netsim.api.user;

import java.sql.ResultSet;
import java.sql.SQLException;
import java.time.OffsetDateTime;
import java.util.Locale;
import java.util.Optional;
import java.util.UUID;

import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Repository;

/** All SQL for users. Every value is a bound parameter; no SQL is ever built from strings. */
@Repository
public class UserRepository {

    private final JdbcClient jdbc;

    public UserRepository(JdbcClient jdbc) {
        this.jdbc = jdbc;
    }

    /** Emails are compared case-insensitively: we store and look them up trimmed and lower-cased. */
    public static String normalizeEmail(String email) {
        return email == null ? "" : email.trim().toLowerCase(Locale.ROOT);
    }

    public Optional<User> findByEmail(String email) {
        return jdbc.sql("SELECT id, email, password_hash, created_at FROM users WHERE email = :email")
                .param("email", normalizeEmail(email))
                .query(UserRepository::map)
                .optional();
    }

    public Optional<User> findById(UUID id) {
        return jdbc.sql("SELECT id, email, password_hash, created_at FROM users WHERE id = :id")
                .param("id", id)
                .query(UserRepository::map)
                .optional();
    }

    /** Creates the user, or returns empty if the email is already taken (also under a race). */
    public Optional<User> insert(String email, String passwordHash) {
        return jdbc.sql("""
                INSERT INTO users (id, email, password_hash) VALUES (:id, :email, :hash)
                ON CONFLICT (email) DO NOTHING
                RETURNING id, email, password_hash, created_at""")
                .param("id", UUID.randomUUID())
                .param("email", normalizeEmail(email))
                .param("hash", passwordHash)
                .query(UserRepository::map)
                .optional();
    }

    public void updatePassword(UUID id, String passwordHash) {
        jdbc.sql("UPDATE users SET password_hash = :hash, password_changed_at = now() WHERE id = :id")
                .param("hash", passwordHash)
                .param("id", id)
                .update();
    }

    /** Re-hash without touching password_changed_at (used when Argon2 parameters are raised). */
    public void upgradeHash(UUID id, String passwordHash) {
        jdbc.sql("UPDATE users SET password_hash = :hash WHERE id = :id")
                .param("hash", passwordHash)
                .param("id", id)
                .update();
    }

    /** Deletes the user; designs and tokens go with it (ON DELETE CASCADE). */
    public void delete(UUID id) {
        jdbc.sql("DELETE FROM users WHERE id = :id").param("id", id).update();
    }

    private static User map(ResultSet rs, int row) throws SQLException {
        return new User(rs.getObject("id", UUID.class), rs.getString("email"), rs.getString("password_hash"),
                rs.getObject("created_at", OffsetDateTime.class).toInstant());
    }
}
