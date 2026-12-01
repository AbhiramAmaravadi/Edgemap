package dev.netsim.api;

import org.junit.jupiter.api.Test;
import org.springframework.test.context.TestPropertySource;

import dev.netsim.api.support.ApiClient;
import dev.netsim.api.support.IntegrationTest;

/**
 * The whole app with the production origin guard switched on: only requests carrying Vercel's
 * secret header get in, and rate limits then count each visitor separately even though every
 * request arrives from the proxy's address.
 */
@TestPropertySource(properties = "netsim.origin.secret=" + OriginGuardIntegrationTest.SECRET)
class OriginGuardIntegrationTest extends IntegrationTest {

    static final String SECRET = "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";
    private static final String VERCEL_IP = "76.76.21.21";

    private ApiClient viaVercel(String visitorIp) {
        return client().fromIp(VERCEL_IP).withHeader("X-Origin-Secret", SECRET).withHeader("X-Real-IP", visitorIp);
    }

    @Test
    void requestsThatSkipVercelAreRejected() throws Exception {
        client().get("/api/auth/csrf").expectStatus(403);
        client().post("/api/auth/login", ApiClient.json("email", "a@example.com", "password", "whatever-long-enough"))
                .expectStatus(403);
        client().withHeader("X-Origin-Secret", "wrong").get("/api/auth/csrf").expectStatus(403);
    }

    @Test
    void requestsThroughVercelWork() throws Exception {
        viaVercel("198.51.100.1").get("/api/auth/csrf").expectStatus(200);
    }

    @Test
    void theHostsHealthCheckStillWorksDirectly() throws Exception {
        client().get("/actuator/health").expectStatus(200);
        client().get("/actuator/health/liveness").expectStatus(200);
    }

    @Test
    void rateLimitsCountEachVisitorNotTheProxy() throws Exception {
        // EMAIL_PER_IP allows 10 email-sending requests per hour from one visitor.
        for (int i = 0; i < 10; i++) {
            viaVercel("198.51.100.20").post("/api/auth/signup", ApiClient.json("email", uniqueEmail("visitor-a"))).expectStatus(202);
        }
        viaVercel("198.51.100.20").post("/api/auth/signup", ApiClient.json("email", uniqueEmail("visitor-a"))).expectStatus(429);

        // A different visitor behind the same proxy address is unaffected.
        viaVercel("198.51.100.21").post("/api/auth/signup", ApiClient.json("email", uniqueEmail("visitor-b"))).expectStatus(202);
    }
}
