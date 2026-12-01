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
 * <li><b>Real client IP.</b> Only once the secret checks out do we trust the client-IP header
 * ({@code netsim.origin.client-ip-header}, default {@code X-Real-IP}) and make it the request's
 * remote address, which rate limiting and the audit log use (see {@link ClientIp}). For a list
 * header ({@code X-Forwarded-For}, {@code X-Vercel-Forwarded-For}) the leftmost entry is used,
 * because Vercel overwrites it with the visitor's address and proxies behind Vercel only append.
 * Any other header must hold exactly one address. Without step 1, anyone could send a fake header
 * to dodge rate limits.</li>
 * </ol>
 *
 * <p>Which header carries the visitor's address depends on the hosts in between. Setting
 * {@code netsim.origin.debug-headers=true} logs the candidate headers of each verified request, so
 * the choice can be checked against real traffic. It logs IP addresses, so turn it off afterwards.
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
    static final String DEFAULT_CLIENT_IP_HEADER = "X-Real-IP";
    private static final List<String> DEBUG_HEADERS = List.of(
            "X-Real-IP", "X-Forwarded-For", "X-Vercel-Forwarded-For", "True-Client-IP", "CF-Connecting-IP", "Forwarded");
    private static final org.slf4j.Logger log = org.slf4j.LoggerFactory.getLogger(OriginGuardFilter.class);
    static final int MIN_SECRET_LENGTH = 32;

    private static final Pattern IPV4 =
            Pattern.compile("^((25[0-5]|2[0-4]\\d|1\\d\\d|[1-9]?\\d)\\.){3}(25[0-5]|2[0-4]\\d|1\\d\\d|[1-9]?\\d)$");
    private static final Pattern IPV6 = Pattern.compile("^[0-9A-Fa-f:.]{2,45}$");

    private final List<byte[]> secrets; // empty = guard disabled
    private final String clientIpHeader;
    private final boolean debugHeaders;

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
        String header = origin == null || origin.clientIpHeader() == null ? "" : origin.clientIpHeader().trim();
        this.clientIpHeader = header.isEmpty() ? DEFAULT_CLIENT_IP_HEADER : header;
        this.debugHeaders = origin != null && origin.debugHeaders();
        if (debugHeaders && !secrets.isEmpty()) {
            log.warn("netsim.origin.debug-headers=true: client-IP headers are logged. Turn it off after checking.");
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
        String value = request.getHeader(clientIpHeader);
        String clientIp = validIp(isList(clientIpHeader) ? leftmost(value) : value);
        if (debugHeaders) logHeaders(request, clientIp);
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

    /** {@code X-Forwarded-For} and similar hold a list; every other header must be one address. */
    static boolean isList(String header) {
        return header.toLowerCase(java.util.Locale.ROOT).endsWith("forwarded-for");
    }

    /** The first entry of a comma-separated header such as {@code X-Forwarded-For}. */
    static String leftmost(String value) {
        if (value == null) return null;
        int comma = value.indexOf(',');
        return comma < 0 ? value : value.substring(0, comma);
    }

    private void logHeaders(HttpServletRequest request, String chosen) {
        StringBuilder b = new StringBuilder("origin debug: remote=").append(clean(request.getRemoteAddr()))
                .append(" chosen(").append(clientIpHeader).append(")=").append(chosen);
        for (String h : DEBUG_HEADERS) b.append(' ').append(h).append('=').append(clean(request.getHeader(h)));
        log.info(b.toString());
    }

    /** Headers come from outside: keep them on one short line so they can't forge log entries. */
    static String clean(String value) {
        if (value == null) return "-";
        String v = value.replaceAll("[\\p{Cntrl}]", "?");
        return v.length() > 200 ? v.substring(0, 200) + "…" : v;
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
