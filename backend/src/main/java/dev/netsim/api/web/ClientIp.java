package dev.netsim.api.web;

import jakarta.servlet.http.HttpServletRequest;

/**
 * The client's IP address, used for rate limiting and the audit log.
 *
 * <p>We deliberately read {@code getRemoteAddr()} and never an {@code X-Forwarded-For} header
 * directly: anyone can send that header and pick their own "IP" to dodge rate limits. Behind a
 * trusted proxy (Render, Vercel), set {@code server.forward-headers-strategy=native} so the servlet
 * container fills in the real address from the proxy's header.
 */
public final class ClientIp {

    private ClientIp() {}

    public static String of(HttpServletRequest request) {
        String ip = request.getRemoteAddr();
        return ip == null ? "unknown" : ip;
    }
}
