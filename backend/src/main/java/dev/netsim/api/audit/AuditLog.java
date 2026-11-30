package dev.netsim.api.audit;

import java.util.UUID;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Component;

/**
 * Records security events (logins, failures, password changes ...) in the audit_events table and
 * the application log. It only takes an event name, a user id and an IP, so secrets such as
 * passwords, tokens, session IDs or email addresses cannot end up here by accident.
 */
@Component
public class AuditLog {

    public enum Event {
        SIGNUP_REQUESTED, SIGNUP_EXISTING_EMAIL, SIGNUP_COMPLETED,
        LOGIN_OK, LOGIN_FAILED, LOGIN_RATE_LIMITED, LOGOUT,
        RESET_REQUESTED, PASSWORD_RESET, PASSWORD_CHANGED, PASSWORD_CHECK_FAILED,
        ACCOUNT_DELETED
    }

    private static final Logger log = LoggerFactory.getLogger("netsim.audit");

    private final JdbcClient jdbc;

    public AuditLog(JdbcClient jdbc) {
        this.jdbc = jdbc;
    }

    public void record(Event event, UUID userId, String ip) {
        log.info("event={} user={} ip={}", event, userId, ip);
        jdbc.sql("INSERT INTO audit_events (event, user_id, ip) VALUES (:event, :user, :ip)")
                .param("event", event.name())
                .param("user", userId)
                .param("ip", ip == null ? null : ip.substring(0, Math.min(ip.length(), 45)))
                .update();
    }
}
