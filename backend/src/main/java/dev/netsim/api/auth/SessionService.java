package dev.netsim.api.auth;

import java.util.List;
import java.util.UUID;

import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import jakarta.servlet.http.HttpSession;

import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.security.core.context.SecurityContext;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.security.web.authentication.logout.SecurityContextLogoutHandler;
import org.springframework.security.web.context.SecurityContextRepository;
import org.springframework.security.web.csrf.CsrfTokenRepository;
import org.springframework.session.FindByIndexNameSessionRepository;
import org.springframework.session.Session;
import org.springframework.stereotype.Service;

/**
 * Starts and ends server-side sessions. The browser only ever holds a random session ID in an
 * HttpOnly cookie; who you are is stored in Postgres (Spring Session JDBC).
 */
@Service
public class SessionService {

    private final SecurityContextRepository contextRepository;
    private final CsrfTokenRepository csrfTokens;
    private final FindByIndexNameSessionRepository<? extends Session> sessions;

    public SessionService(SecurityContextRepository contextRepository, CsrfTokenRepository csrfTokens,
            FindByIndexNameSessionRepository<? extends Session> sessions) {
        this.contextRepository = contextRepository;
        this.csrfTokens = csrfTokens;
        this.sessions = sessions;
    }

    /**
     * Logs the user in on this request. Any session the browser already had is thrown away and a new
     * one with a new ID is created, which defeats session fixation (an attacker who planted a
     * session ID before login gains nothing). The CSRF token is rotated for the same reason.
     */
    public void start(CurrentUser user, HttpServletRequest request, HttpServletResponse response) {
        HttpSession old = request.getSession(false);
        if (old != null) old.invalidate();
        request.getSession(true);

        Authentication auth = UsernamePasswordAuthenticationToken.authenticated(user, null,
                List.of(new SimpleGrantedAuthority("ROLE_USER")));
        SecurityContext context = SecurityContextHolder.createEmptyContext();
        context.setAuthentication(auth);
        SecurityContextHolder.setContext(context);
        contextRepository.saveContext(context, request, response);
        rotateCsrf(request, response);
    }

    /** Logs out: deletes the session on the server (not just the cookie) and rotates the CSRF token. */
    public void end(HttpServletRequest request, HttpServletResponse response) {
        new SecurityContextLogoutHandler().logout(request, response, SecurityContextHolder.getContext().getAuthentication());
        rotateCsrf(request, response);
    }

    /** Ends every session of the user, on every device. */
    public void endAll(UUID userId) {
        sessions.findByPrincipalName(userId.toString()).keySet().forEach(sessions::deleteById);
    }

    /** Ends the user's other sessions and gives the current one a new ID. */
    public void endOthers(UUID userId, HttpServletRequest request) {
        HttpSession current = request.getSession(false);
        String keep = current == null ? null : current.getId();
        sessions.findByPrincipalName(userId.toString()).keySet().stream()
                .filter(id -> !id.equals(keep))
                .forEach(sessions::deleteById);
        if (current != null) request.changeSessionId();
    }

    private void rotateCsrf(HttpServletRequest request, HttpServletResponse response) {
        // Clears the XSRF-TOKEN cookie; the frontend fetches a fresh one before its next change.
        csrfTokens.saveToken(null, request, response);
    }
}
