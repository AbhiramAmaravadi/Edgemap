package dev.netsim.api;

import static org.assertj.core.api.Assertions.assertThat;

import org.junit.jupiter.api.Test;

import dev.netsim.api.support.ApiClient;
import dev.netsim.api.support.ApiClient.Response;
import dev.netsim.api.support.IntegrationTest;

/** Session cookies, logout, timeouts and CSRF protection. */
class SessionAndCsrfTest extends IntegrationTest {

    static final String PASSWORD = "lantern orbit pebble fjord";

    @Test
    void sessionCookieIsHostOnlyHttpOnlySecureLax() throws Exception {
        String email = uniqueEmail("cookie");
        createAccount(email, PASSWORD);
        Response login = client().post("/api/auth/login", ApiClient.json("email", email, "password", PASSWORD)).expectStatus(200);
        String cookie = login.setCookie(SESSION_COOKIE);
        assertThat(cookie).isNotNull().contains("HttpOnly", "Secure", "SameSite=Lax", "Path=/").doesNotContainIgnoringCase("Domain=");
    }

    @Test
    void eachLoginGetsAFreshSessionId() throws Exception {
        String email = uniqueEmail("fixation");
        createAccount(email, PASSWORD);
        ApiClient c = loggedIn(email, PASSWORD);
        String first = c.cookie(SESSION_COOKIE);
        c.post("/api/auth/login", ApiClient.json("email", email, "password", PASSWORD)).expectStatus(200);
        assertThat(c.cookie(SESSION_COOKIE)).isNotNull().isNotEqualTo(first);

        ApiClient replay = client();
        replay.setCookie(SESSION_COOKIE, first);
        replay.get("/api/me").expectStatus(401);
    }

    @Test
    void plantedSessionIdIsNotKeptOnLogin() throws Exception {
        String email = uniqueEmail("planted");
        createAccount(email, PASSWORD);
        ApiClient c = client();
        c.setCookie(SESSION_COOKIE, "attacker-chosen-session-id");
        c.post("/api/auth/login", ApiClient.json("email", email, "password", PASSWORD)).expectStatus(200);
        assertThat(c.cookie(SESSION_COOKIE)).isNotEqualTo("attacker-chosen-session-id");
    }

    @Test
    void logoutKillsTheSessionOnTheServer() throws Exception {
        String email = uniqueEmail("logout");
        createAccount(email, PASSWORD);
        ApiClient c = loggedIn(email, PASSWORD);
        String stolen = c.cookie(SESSION_COOKIE);

        c.post("/api/auth/logout", null).expectStatus(204);
        c.get("/api/me").expectStatus(401);

        ApiClient attacker = client();
        attacker.setCookie(SESSION_COOKIE, stolen);
        attacker.get("/api/me").expectStatus(401);
    }

    @Test
    void sessionsEndAfterTheAbsoluteTimeoutEvenIfActive() throws Exception {
        String email = uniqueEmail("old");
        createAccount(email, PASSWORD);
        ApiClient c = loggedIn(email, PASSWORD);
        c.get("/api/me").expectStatus(200);
        jdbc.sql("UPDATE spring_session SET creation_time = creation_time - :ms").param("ms", 13L * 3600 * 1000).update();
        c.get("/api/me").expectStatus(401);
    }

    @Test
    void sessionIsStoredServerSideAndCookieHoldsOnlyAnId() throws Exception {
        String email = uniqueEmail("server");
        createAccount(email, PASSWORD);
        loggedIn(email, PASSWORD);
        String userId = jdbc.sql("SELECT id::text FROM users WHERE email = :e").param("e", email).query(String.class).single();
        assertThat(jdbc.sql("SELECT count(*) FROM spring_session WHERE principal_name = :p").param("p", userId).query(Long.class).single()).isEqualTo(1);
        assertThat(jdbc.sql("SELECT max_inactive_interval FROM spring_session WHERE principal_name = :p").param("p", userId).query(Integer.class).single())
                .as("30 minute idle timeout").isEqualTo(1800);
    }

    @Test
    void stateChangingRequestsWithoutCsrfTokenAreRejected() throws Exception {
        String email = uniqueEmail("csrf");
        createAccount(email, PASSWORD);

        // Login CSRF: another site must not be able to log you into its account.
        Response r = client().withoutCsrfHeader().post("/api/auth/login", ApiClient.json("email", email, "password", PASSWORD)).expectStatus(403);
        assertThat(r.code()).isEqualTo("csrf");

        ApiClient c = loggedIn(email, PASSWORD);
        c.withoutCsrfHeader();
        c.put("/api/designs/custom", "{\"data\":{\"nodes\":[]}}").expectStatus(403);
        c.post("/api/auth/logout", null).expectStatus(403);
        c.get("/api/me").expectStatus(200); // reads stay fine
    }

    @Test
    void csrfHeaderMustMatchThisBrowsersCookie() throws Exception {
        ApiClient attacker = client();
        attacker.get("/api/auth/csrf");
        String attackersToken = attacker.cookie(ApiClient.CSRF_COOKIE);

        ApiClient victim = client();
        victim.get("/api/auth/csrf");
        victim.withCsrfHeader(attackersToken);
        victim.post("/api/auth/signup", ApiClient.json("email", uniqueEmail("x"))).expectStatus(403);
    }

    @Test
    void csrfCookieIsReadableByScriptButStrictSameSite() throws Exception {
        Response r = client().get("/api/auth/csrf").expectStatus(200);
        // Read the cookie object: MockMvc's Set-Cookie rendering drops SameSite set as an attribute.
        jakarta.servlet.http.Cookie cookie = r.raw().getCookie(ApiClient.CSRF_COOKIE);
        assertThat(cookie).isNotNull();
        assertThat(cookie.getAttribute("SameSite")).isEqualTo("Strict");
        assertThat(cookie.getSecure()).isTrue();
        assertThat(cookie.isHttpOnly()).isFalse();
    }

    @Test
    void csrfTokenRotatesOnLogin() throws Exception {
        String email = uniqueEmail("rotate");
        createAccount(email, PASSWORD);
        ApiClient c = client();
        c.get("/api/auth/csrf");
        String before = c.cookie(ApiClient.CSRF_COOKIE);
        c.post("/api/auth/login", ApiClient.json("email", email, "password", PASSWORD)).expectStatus(200);
        c.get("/api/auth/csrf");
        assertThat(c.cookie(ApiClient.CSRF_COOKIE)).isNotNull().isNotEqualTo(before);
    }
}
