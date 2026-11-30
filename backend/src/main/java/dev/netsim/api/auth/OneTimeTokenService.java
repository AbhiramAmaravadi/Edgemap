package dev.netsim.api.auth;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.security.SecureRandom;
import java.time.Duration;
import java.util.Base64;
import java.util.HexFormat;
import java.util.Optional;
import java.util.UUID;

import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;

/**
 * Tokens for emailed links (finish sign-up, reset password).
 *
 * <ul>
 * <li>256 random bits from {@link SecureRandom}, so they cannot be guessed.</li>
 * <li>Only the SHA-256 hash is stored. Someone who reads the database still cannot use a link.
 *     A fast hash is fine here (unlike for passwords) because the input is already random.</li>
 * <li>Single use: redeeming deletes the row in the same statement ({@code DELETE ... RETURNING}),
 *     so two simultaneous requests cannot both succeed.</li>
 * <li>Short-lived, and issuing a new token for the same purpose revokes the older ones.</li>
 * </ul>
 */
@Service
public class OneTimeTokenService {

    public static final Duration SIGNUP_TTL = Duration.ofHours(1);
    public static final Duration RESET_TTL = Duration.ofMinutes(30);

    private static final int MAX_TOKEN_LENGTH = 100;

    private final JdbcClient jdbc;
    private final SecureRandom random = new SecureRandom();

    public OneTimeTokenService(JdbcClient jdbc) {
        this.jdbc = jdbc;
    }

    public String issueSignup(String email) {
        jdbc.sql("DELETE FROM one_time_tokens WHERE purpose = 'SIGNUP' AND email = :email").param("email", email).update();
        String token = newToken();
        jdbc.sql("""
                INSERT INTO one_time_tokens (token_hash, purpose, email, expires_at)
                VALUES (:hash, 'SIGNUP', :email, now() + make_interval(secs => :ttl))""")
                .param("hash", hash(token))
                .param("email", email)
                .param("ttl", SIGNUP_TTL.toSeconds())
                .update();
        return token;
    }

    public String issueReset(UUID userId) {
        jdbc.sql("DELETE FROM one_time_tokens WHERE purpose = 'RESET_PASSWORD' AND user_id = :user").param("user", userId).update();
        String token = newToken();
        jdbc.sql("""
                INSERT INTO one_time_tokens (token_hash, purpose, user_id, expires_at)
                VALUES (:hash, 'RESET_PASSWORD', :user, now() + make_interval(secs => :ttl))""")
                .param("hash", hash(token))
                .param("user", userId)
                .param("ttl", RESET_TTL.toSeconds())
                .update();
        return token;
    }

    /** The email a valid sign-up token belongs to, without using it up. */
    public Optional<String> peekSignup(String token) {
        if (!plausible(token)) return Optional.empty();
        return jdbc.sql("SELECT email FROM one_time_tokens WHERE token_hash = :hash AND purpose = 'SIGNUP' AND expires_at > now()")
                .param("hash", hash(token))
                .query(String.class)
                .optional();
    }

    /** The user a valid reset token belongs to, without using it up. */
    public Optional<UUID> peekReset(String token) {
        if (!plausible(token)) return Optional.empty();
        return jdbc.sql("SELECT user_id FROM one_time_tokens WHERE token_hash = :hash AND purpose = 'RESET_PASSWORD' AND expires_at > now()")
                .param("hash", hash(token))
                .query(UUID.class)
                .optional();
    }

    /** Uses up the token. Returns false if it was already used or has expired meanwhile. */
    public boolean redeem(String token) {
        if (!plausible(token)) return false;
        return jdbc.sql("DELETE FROM one_time_tokens WHERE token_hash = :hash AND expires_at > now() RETURNING token_hash")
                .param("hash", hash(token))
                .query(String.class)
                .optional()
                .isPresent();
    }

    /** Revokes outstanding reset links of a user (after a successful reset or password change). */
    public void revokeResets(UUID userId) {
        jdbc.sql("DELETE FROM one_time_tokens WHERE purpose = 'RESET_PASSWORD' AND user_id = :user").param("user", userId).update();
    }

    @Scheduled(fixedDelayString = "PT1H", initialDelayString = "PT5M")
    public void deleteExpired() {
        jdbc.sql("DELETE FROM one_time_tokens WHERE expires_at <= now()").update();
    }

    private String newToken() {
        byte[] bytes = new byte[32];
        random.nextBytes(bytes);
        return Base64.getUrlEncoder().withoutPadding().encodeToString(bytes);
    }

    private static boolean plausible(String token) {
        return token != null && !token.isEmpty() && token.length() <= MAX_TOKEN_LENGTH;
    }

    static String hash(String token) {
        try {
            byte[] digest = MessageDigest.getInstance("SHA-256").digest(token.getBytes(StandardCharsets.UTF_8));
            return HexFormat.of().formatHex(digest);
        }
        catch (NoSuchAlgorithmException ex) {
            throw new IllegalStateException(ex);
        }
    }
}
