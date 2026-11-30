package dev.netsim.api.support;

import java.util.UUID;

import org.junit.jupiter.api.BeforeEach;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.context.annotation.Import;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.web.servlet.MockMvc;
import org.testcontainers.postgresql.PostgreSQLContainer;

import dev.netsim.api.auth.RateLimiter;

/**
 * Base class for tests that run the whole application against a real PostgreSQL (Testcontainers,
 * needs Docker). Just like production, Flyway migrates as the schema owner and the application
 * connects as the least-privilege {@code netsim_app} role.
 */
@SpringBootTest(properties = {
        "netsim.mail.mode=log",
        "netsim.breach-check.enabled=false",
        "spring.session.jdbc.cleanup-cron=-" })
@AutoConfigureMockMvc
@Import(TestBeans.class)
public abstract class IntegrationTest {

    public static final String SESSION_COOKIE = "__Host-netsim_session";

    static final PostgreSQLContainer POSTGRES = new PostgreSQLContainer("postgres:18-alpine")
            .withInitScript("db/test-roles.sql");

    static {
        POSTGRES.start(); // one container for the whole test run; Testcontainers stops it at JVM exit
    }

    @DynamicPropertySource
    static void database(DynamicPropertyRegistry registry) {
        registry.add("spring.datasource.url", POSTGRES::getJdbcUrl);
        registry.add("spring.datasource.username", () -> "netsim_app");
        registry.add("spring.datasource.password", () -> "netsim_app_test");
        registry.add("spring.flyway.url", POSTGRES::getJdbcUrl);
        registry.add("spring.flyway.user", POSTGRES::getUsername);
        registry.add("spring.flyway.password", POSTGRES::getPassword);
    }

    @Autowired
    protected MockMvc mvc;

    @Autowired
    protected JdbcClient jdbc;

    @Autowired
    protected Mailbox mailbox;

    @Autowired
    protected RateLimiter rateLimiter;

    @BeforeEach
    void resetSharedState() {
        rateLimiter.reset();
        mailbox.clear();
    }

    protected ApiClient client() {
        return new ApiClient(mvc);
    }

    protected static String uniqueEmail(String name) {
        return name + "-" + UUID.randomUUID().toString().substring(0, 8) + "@example.com";
    }

    /** Runs the real two-step sign-up (email, then link + password). */
    protected void createAccount(String email, String password) throws Exception {
        ApiClient c = client();
        c.post("/api/auth/signup", "{\"email\":\"" + email + "\"}").expectStatus(202);
        String token = mailbox.await(email).token("signup");
        c.post("/api/auth/signup/complete", ApiClient.json("token", token, "password", password)).expectStatus(200);
    }

    protected ApiClient loggedIn(String email, String password) throws Exception {
        ApiClient c = client();
        c.post("/api/auth/login", ApiClient.json("email", email, "password", password)).expectStatus(200);
        return c;
    }
}
