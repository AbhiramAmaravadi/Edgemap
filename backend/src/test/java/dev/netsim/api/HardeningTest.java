package dev.netsim.api;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import org.junit.jupiter.api.Test;
import org.springframework.dao.DataAccessException;

import dev.netsim.api.support.ApiClient;
import dev.netsim.api.support.ApiClient.Response;
import dev.netsim.api.support.IntegrationTest;

/** Security headers, error messages, exposed endpoints and database privileges. */
class HardeningTest extends IntegrationTest {

    @Test
    void responsesCarrySecurityHeaders() throws Exception {
        Response r = client().get("/api/me");
        assertThat(r.raw().getHeader("X-Content-Type-Options")).isEqualTo("nosniff");
        assertThat(r.raw().getHeader("X-Frame-Options")).isEqualTo("DENY");
        assertThat(r.raw().getHeader("Content-Security-Policy")).isEqualTo("default-src 'none'; frame-ancestors 'none'");
        assertThat(r.raw().getHeader("Referrer-Policy")).isEqualTo("no-referrer");
        assertThat(r.raw().getHeader("Cache-Control")).contains("no-store");
    }

    @Test
    void errorsAreGenericAndLeakNoInternals() throws Exception {
        Response bad = client().post("/api/auth/login", "{\"email\": oops").expectStatus(400);
        assertThat(bad.code()).isEqualTo("invalid-json");
        assertThat(bad.body()).doesNotContain("Exception", "jackson", "at dev.", "oops");

        Response missing = client().post("/api/auth/login", "{}").expectStatus(400);
        assertThat(missing.code()).isEqualTo("invalid-input");
        assertThat(missing.json().path("fields").has("email")).isTrue();
    }

    @Test
    void unknownApiPathsAndActuatorInternalsAreClosed() throws Exception {
        client().get("/actuator/env").expectStatus(401);
        client().get("/actuator/heapdump").expectStatus(401);
        client().get("/admin").expectStatus(401);
        Response health = client().get("/actuator/health").expectStatus(200);
        assertThat(health.body()).contains("UP").doesNotContain("components", "db");
    }

    @Test
    void appDatabaseRoleCannotChangeTheSchema() {
        assertThatThrownBy(() -> jdbc.sql("DROP TABLE designs").update()).isInstanceOf(DataAccessException.class);
        assertThatThrownBy(() -> jdbc.sql("CREATE TABLE sneaky (id int)").update()).isInstanceOf(DataAccessException.class);
        assertThatThrownBy(() -> jdbc.sql("ALTER TABLE users ADD COLUMN is_admin boolean").update()).isInstanceOf(DataAccessException.class);
        assertThatThrownBy(() -> jdbc.sql("SELECT count(*) FROM flyway_schema_history").query(Long.class).single())
                .isInstanceOf(DataAccessException.class);
    }

    @Test
    void sqlInjectionInEmailIsJustAString() throws Exception {
        Response r = client().post("/api/auth/login", ApiClient.json("email", "x@example.com' OR '1'='1", "password", "anything at all")).expectStatus(400);
        assertThat(r.code()).isEqualTo("invalid-input");
        client().post("/api/auth/password/forgot", ApiClient.json("email", "a@b.co'); DROP TABLE users;--")).expectStatus(400);
        assertThat(jdbc.sql("SELECT count(*) FROM users").query(Long.class).single()).isNotNegative();
    }
}
