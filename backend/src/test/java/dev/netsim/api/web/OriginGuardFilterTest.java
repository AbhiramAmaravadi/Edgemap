package dev.netsim.api.web;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.time.Duration;

import org.junit.jupiter.api.Test;
import org.springframework.mock.web.MockFilterChain;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpServletResponse;

import dev.netsim.api.config.NetsimProperties;

/** Unit tests for the "only through Vercel" guard. No Spring context or database needed. */
class OriginGuardFilterTest {

    private static final String SECRET = "a".repeat(64);
    private static final String OLD_SECRET = "b".repeat(64);
    private static final String PROXY_IP = "76.76.21.21";

    @Test
    void directRequestsWithoutTheSecretAreRejected() throws Exception {
        Result r = run(guard(SECRET, true), request("POST", "/api/auth/login", null, null));
        assertThat(r.response.getStatus()).isEqualTo(403);
        assertThat(r.chain.getRequest()).as("the app never sees the request").isNull();
        assertThat(r.response.getContentAsString()).doesNotContain("secret", "Origin");
    }

    @Test
    void aWrongSecretIsRejected() throws Exception {
        Result r = run(guard(SECRET, true), request("GET", "/api/me", "a".repeat(63) + "b", null));
        assertThat(r.response.getStatus()).isEqualTo(403);
    }

    @Test
    void forgedClientIpWithoutTheSecretGetsNowhere() throws Exception {
        Result r = run(guard(SECRET, true), request("POST", "/api/auth/login", null, "198.51.100.7"));
        assertThat(r.response.getStatus()).isEqualTo(403);
        assertThat(r.chain.getRequest()).isNull();
    }

    @Test
    void withTheSecretTheVisitorsIpBecomesTheRemoteAddress() throws Exception {
        Result r = run(guard(SECRET, true), request("POST", "/api/auth/login", SECRET, "198.51.100.7"));
        assertThat(r.response.getStatus()).isEqualTo(200);
        assertThat(r.chain.getRequest().getRemoteAddr()).isEqualTo("198.51.100.7");
    }

    @Test
    void ipv6ClientAddressesWork() throws Exception {
        Result r = run(guard(SECRET, true), request("GET", "/api/me", SECRET, "2001:DB8::1"));
        assertThat(r.chain.getRequest().getRemoteAddr()).isEqualTo("2001:db8::1");
    }

    @Test
    void junkInTheIpHeaderIsIgnored() throws Exception {
        for (String junk : new String[] {"999.1.1.1", "1.2.3.4, 5.6.7.8", "evil\nINJECTED log line", "localhost", ""}) {
            Result r = run(guard(SECRET, true), request("GET", "/api/me", SECRET, junk));
            assertThat(r.chain.getRequest().getRemoteAddr()).as(junk).isEqualTo(PROXY_IP);
        }
    }

    @Test
    void healthCheckStaysOpenForTheHostButOnlyForGet() throws Exception {
        assertThat(run(guard(SECRET, true), request("GET", "/actuator/health", null, null)).response.getStatus()).isEqualTo(200);
        assertThat(run(guard(SECRET, true), request("GET", "/actuator/health/liveness", null, null)).response.getStatus()).isEqualTo(200);
        assertThat(run(guard(SECRET, true), request("POST", "/actuator/health", null, null)).response.getStatus()).isEqualTo(403);
        assertThat(run(guard(SECRET, true), request("GET", "/actuator/healthz", null, null)).response.getStatus()).isEqualTo(403);
        assertThat(run(guard(SECRET, true), request("GET", "/actuator/env", null, null)).response.getStatus()).isEqualTo(403);
    }

    @Test
    void bothValuesWorkWhileRotatingTheSecret() throws Exception {
        OriginGuardFilter rotating = guard(SECRET + "," + OLD_SECRET, true);
        assertThat(run(rotating, request("GET", "/api/me", SECRET, null)).response.getStatus()).isEqualTo(200);
        assertThat(run(rotating, request("GET", "/api/me", OLD_SECRET, null)).response.getStatus()).isEqualTo(200);
        assertThat(run(rotating, request("GET", "/api/me", "c".repeat(64), null)).response.getStatus()).isEqualTo(403);
    }

    @Test
    void productionRefusesToStartWithoutASecret() {
        assertThatThrownBy(() -> guard("", true)).isInstanceOf(IllegalStateException.class);
        assertThatThrownBy(() -> guard(null, true)).isInstanceOf(IllegalStateException.class);
    }

    @Test
    void shortSecretsAreRefused() {
        assertThatThrownBy(() -> guard("too-short", false)).isInstanceOf(IllegalStateException.class)
                .hasMessageContaining("at least 32");
    }

    @Test
    void withoutASecretInDevelopmentNothingChanges() throws Exception {
        Result r = run(guard("", false), request("POST", "/api/auth/login", null, "198.51.100.7"));
        assertThat(r.response.getStatus()).isEqualTo(200);
        assertThat(r.chain.getRequest().getRemoteAddr()).as("X-Real-IP is not trusted without the guard").isEqualTo(PROXY_IP);
    }

    @Test
    void theClientIpHeaderIsConfigurableAndListsUseTheLeftmostEntry() throws Exception {
        OriginGuardFilter filter = guard(SECRET, true, "X-Forwarded-For");
        MockHttpServletRequest r = request("GET", "/api/auth/csrf", SECRET, "203.0.113.99"); // X-Real-IP now ignored
        r.addHeader("X-Forwarded-For", "198.51.100.7, 76.76.21.21");

        assertThat(run(filter, r).chain.getRequest().getRemoteAddr()).isEqualTo("198.51.100.7");
    }

    @Test
    void aMissingConfiguredHeaderLeavesTheProxyAddress() throws Exception {
        OriginGuardFilter filter = guard(SECRET, true, "X-Forwarded-For");
        Result r = run(filter, request("GET", "/api/auth/csrf", SECRET, null));

        assertThat(r.response.getStatus()).isEqualTo(200);
        assertThat(r.chain.getRequest().getRemoteAddr()).isEqualTo(PROXY_IP);
    }

    @Test
    void loggedHeaderValuesCannotForgeLogLines() {
        assertThat(OriginGuardFilter.clean("1.2.3.4\nINFO fake entry")).isEqualTo("1.2.3.4?INFO fake entry");
        assertThat(OriginGuardFilter.clean(null)).isEqualTo("-");
        assertThat(OriginGuardFilter.clean("x".repeat(500))).hasSize(201);
        assertThat(OriginGuardFilter.leftmost("a, b")).isEqualTo("a");
        assertThat(OriginGuardFilter.leftmost("a")).isEqualTo("a");
        assertThat(OriginGuardFilter.isList("X-Forwarded-For")).isTrue();
        assertThat(OriginGuardFilter.isList("x-vercel-forwarded-for")).isTrue();
        assertThat(OriginGuardFilter.isList("X-Real-IP")).isFalse();
    }

    @Test
    void productionReadsTheVisitorFromVercelsForwardedHeader() throws Exception {
        OriginGuardFilter filter = guard(SECRET, true, "Forwarded");
        MockHttpServletRequest r = request("GET", "/api/auth/csrf", SECRET, "7.7.7.7");
        r.addHeader("X-Forwarded-For", "6.6.6.6, 3.142.134.40");
        r.addHeader("Forwarded", "for=50.93.222.115;host=edgemap-api.onrender.com;proto=https");

        assertThat(run(filter, r).chain.getRequest().getRemoteAddr()).isEqualTo("50.93.222.115");
    }

    @Test
    void anythingOddInTheForwardedHeaderFallsBackToTheProxyAddress() throws Exception {
        OriginGuardFilter filter = guard(SECRET, true, "Forwarded");
        for (String[] headers : new String[][] {
                {"for=9.9.9.9, for=10.1.1.1"},          // a list: someone else's entry slipped in
                {"for=9.9.9.9;for=10.1.1.1"},           // two for= parameters
                {"for=9.9.9.9", "for=11.1.1.1"},         // the header sent twice
                {"host=x;proto=https"},                  // no for=
                {"for=unknown"}, {"for=_hidden"}, {"garbage"}}) {
            MockHttpServletRequest r = request("GET", "/api/auth/csrf", SECRET, null);
            for (String h : headers) r.addHeader("Forwarded", h);
            assertThat(run(filter, r).chain.getRequest().getRemoteAddr()).as(String.join(" | ", headers)).isEqualTo(PROXY_IP);
        }
    }

    @Test
    void forwardedAddressFormsAreUnderstood() {
        assertThat(OriginGuardFilter.forwardedFor("for=203.0.113.7;proto=https")).isEqualTo("203.0.113.7");
        assertThat(OriginGuardFilter.forwardedFor("For=203.0.113.7:8443")).isEqualTo("203.0.113.7");
        assertThat(OriginGuardFilter.forwardedFor("for=\"[2001:db8::1]:4711\"")).isEqualTo("2001:db8::1");
        assertThat(OriginGuardFilter.forwardedFor("for=2001:db8::1")).isEqualTo("2001:db8::1");
        assertThat(OriginGuardFilter.forwardedFor("for=1.2.3.4:abc")).isNull();
        assertThat(OriginGuardFilter.forwardedFor(null)).isNull();
    }

    // ---------- helpers ----------

    private record Result(MockHttpServletResponse response, MockFilterChain chain) {}

    private static Result run(OriginGuardFilter filter, MockHttpServletRequest request) throws Exception {
        MockHttpServletResponse response = new MockHttpServletResponse();
        MockFilterChain chain = new MockFilterChain();
        filter.doFilter(request, response, chain);
        return new Result(response, chain);
    }

    private static MockHttpServletRequest request(String method, String path, String secret, String realIp) {
        MockHttpServletRequest r = new MockHttpServletRequest(method, path);
        r.setRemoteAddr(PROXY_IP);
        if (secret != null) r.addHeader(OriginGuardFilter.SECRET_HEADER, secret);
        if (realIp != null) r.addHeader(OriginGuardFilter.DEFAULT_CLIENT_IP_HEADER, realIp);
        return r;
    }

    private static OriginGuardFilter guard(String secret, boolean required) {
        return guard(secret, required, null);
    }

    private static OriginGuardFilter guard(String secret, boolean required, String header) {
        return new OriginGuardFilter(new NetsimProperties(
                "http://localhost:5173",
                new NetsimProperties.Mail("log", "Edgemap <no-reply@localhost>", "brevo", ""),
                new NetsimProperties.BreachCheck(false),
                new NetsimProperties.Session(Duration.ofHours(12), "netsim_session", false),
                new NetsimProperties.Designs(65536, 50),
                new NetsimProperties.Request(131072),
                new NetsimProperties.Csrf(false, "XSRF-TOKEN"),
                new NetsimProperties.Origin(secret, required, header, false)));
    }
}
