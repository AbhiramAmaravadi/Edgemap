package dev.netsim.api.web;

import static java.nio.charset.StandardCharsets.UTF_8;

import java.io.IOException;
import java.security.MessageDigest;
import java.util.Arrays;
import java.util.List;
import java.util.regex.Pattern;

import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletRequestWrapper;
import jakarta.servlet.http.HttpServletResponse;

import org.springframework.core.Ordered;
import org.springframework.core.annotation.Order;
import org.springframework.stereotype.Component;
import org.springframework.web.filter.OncePerRequestFilter;

import dev.netsim.api.config.NetsimProperties;

/**
 * In production the browser never talks to this server directly: it talks to Vercel, which forwards
 * {@code /api/*} here. This filter makes that the <em>only</em> way in.
 *
 * <ol>
 * <li><b>Origin secret.</b> Vercel adds {@code X-Origin-Secret} to every forwarded request (a
 * {@code set} transform in {@code frontend/vercel.json}, so a visitor's own value is replaced).
 * Requests without the right value, for example sent straight to the {@code onrender.com} address,
 * get 403. The comparison takes the same time however many characters match.</li>
 * <li><b>Real client IP.</b> Only once the secret checks out do we trust Vercel's {@code X-Real-IP}
 * header and make it the request's remote address, which rate limiting and the audit log use (see
 * {@link ClientIp}). Without step 1, anyone could send a fake {@code X-Real-IP} to dodge rate limits.</li>
 * </ol>
 *
 * <p>The health check stays open (GET only, no details) because the host checks it directly.
 * With no secret configured (development and most tests) the filter does nothing; the prod profile
 * sets {@code netsim.origin.required=true}, so a missing secret stops the app from starting.
 *
 * <p>{@code ORIGIN_SECRET} may hold two comma-separated values while rotating: the new one and the
 * old one. Deploy that, update Vercel, then remove the old value.
 */
@Component
@Order(Ordered.HIGHEST_PRECEDENCE)
public class OriginGuardFilter extends OncePerRequestFilter {

    static final String SECRET_HEADER = "X-Origin-Secret";
    static final String CLIENT_IP_HEADER = "X-Real-IP";
    static final int MIN_SECRET_LENGTH = 32;

    private static final Pattern IPV4 =
            Pattern.compile("^((25[0-5]|2[0-4]\\d|1\\d\\d|[1-9]?\\d)\\.){3}(25[0-5]|2[0-4]\\d|1\\d\\d|[1-9]?\\d)$");
    private static final Pattern IPV6 = Pattern.compile("^[0-9A-Fa-f:.]{2,45}$");

    private final List<byte[]> secrets; // empty = guard disabled

    public OriginGuardFilter(NetsimProperties props) {
        NetsimProperties.Origin origin = props.origin();
        String raw = origin == null || origin.secret() == null ? "" : origin.secret();
        boolean required = origin != null && origin.required();

        this.secrets = Arrays.stream(raw.split(","))
                .map(String::trim)
                .filter(s -> !s.isEmpty())
                .map(s -> {
                    if (s.length() < MIN_SECRET_LENGTH) {
                        throw new IllegalStateException("ORIGIN_SECRET values must be at least " + MIN_SECRET_LENGTH
                                + " characters (generate one with: openssl rand -hex 32)");
                    }
                    return s.getBytes(UTF_8);
                })
                .toList();
        if (required && secrets.isEmpty()) {
            throw new IllegalStateException("netsim.origin.required=true but ORIGIN_SECRET is not set");
        }
    }

    @Override
    protected boolean shouldNotFilter(HttpServletRequest request) {
        if (secrets.isEmpty()) return true;
        String path = request.getRequestURI();
        boolean health = path.equals("/actuator/health") || path.startsWith("/actuator/health/");
        return health && "GET".equals(request.getMethod());
    }

    @Override
    protected void doFilterInternal(HttpServletRequest request, HttpServletResponse response, FilterChain chain)
            throws ServletException, IOException {
        if (!hasValidSecret(request.getHeader(SECRET_HEADER))) {
            response.setStatus(HttpServletResponse.SC_FORBIDDEN);
            response.setContentType("application/problem+json");
            response.getWriter().write("{\"status\":403,\"code\":\"forbidden\",\"detail\":\"You don't have access to this.\"}");
            return;
        }
        String clientIp = validIp(request.getHeader(CLIENT_IP_HEADER));
        chain.doFilter(clientIp == null ? request : new WithClientIp(request, clientIp), response);
    }

    private boolean hasValidSecret(String given) {
        if (given == null) return false;
        byte[] candidate = given.getBytes(UTF_8);
        boolean ok = false;
        for (byte[] secret : secrets) {
            ok |= MessageDigest.isEqual(secret, candidate); // checks every secret, no early exit
        }
        return ok;
    }

    /** Accepts a plain IPv4 or IPv6 literal only, so nothing odd ends up in rate-limit keys or logs. */
    static String validIp(String value) {
        if (value == null) return null;
        String v = value.trim();
        if (IPV4.matcher(v).matches()) return v;
        if (v.indexOf(':') >= 0 && IPV6.matcher(v).matches()) return v.toLowerCase();
        return null;
    }

    private static final class WithClientIp extends HttpServletRequestWrapper {

        private final String ip;

        WithClientIp(HttpServletRequest request, String ip) {
            super(request);
            this.ip = ip;
        }

        @Override
        public String getRemoteAddr() {
            return ip;
        }

        @Override
        public String getRemoteHost() {
            return ip;
        }
    }
}
