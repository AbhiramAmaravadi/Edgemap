package dev.netsim.api.auth;

import java.util.Map;

import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import jakarta.validation.Valid;
import jakarta.validation.constraints.Email;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;

import org.springframework.http.HttpStatus;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.web.csrf.CsrfToken;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

import dev.netsim.api.audit.AuditLog;
import dev.netsim.api.audit.AuditLog.Event;
import dev.netsim.api.web.ClientIp;

/**
 * Public auth endpoints. Every POST here still needs a CSRF token, including login: otherwise
 * another site could log you into an account it controls ("login CSRF").
 */
@RestController
@RequestMapping("/api/auth")
public class AuthController {

    static final String CHECK_INBOX = "If that address can be used, we've sent it an email. Check your inbox (and spam folder).";

    private final AuthService auth;
    private final SessionService sessions;
    private final AuditLog audit;

    public AuthController(AuthService auth, SessionService sessions, AuditLog audit) {
        this.auth = auth;
        this.sessions = sessions;
        this.audit = audit;
    }

    public record EmailRequest(
            @NotBlank(message = "Enter your email.") @Email(message = "Enter a valid email address.") @Size(max = 254) String email) {}

    public record LoginRequest(
            @NotBlank(message = "Enter your email.") @Email(message = "Enter a valid email address.") @Size(max = 254) String email,
            @NotNull(message = "Enter your password.") @Size(max = PasswordPolicy.MAX_LENGTH, message = "Password is too long.") String password) {

        @Override
        public String toString() {
            return "LoginRequest[email=" + email + ", password=***]";
        }
    }

    public record SetPasswordRequest(
            @NotBlank @Size(max = 100) String token,
            @NotNull(message = "Choose a password.") @Size(max = PasswordPolicy.MAX_LENGTH, message = "Password is too long.") String password) {

        @Override
        public String toString() {
            return "SetPasswordRequest[token=***, password=***]";
        }
    }

    /** Sets the XSRF-TOKEN cookie. The frontend calls this before its first POST/PUT/DELETE. */
    @GetMapping("/csrf")
    Map<String, String> csrf(CsrfToken token) {
        return Map.of("headerName", token.getHeaderName(), "token", token.getToken());
    }

    @PostMapping("/signup")
    @ResponseStatus(HttpStatus.ACCEPTED)
    Map<String, String> signup(@Valid @RequestBody EmailRequest body, HttpServletRequest request) {
        auth.requestSignup(body.email(), ClientIp.of(request));
        return Map.of("message", CHECK_INBOX);
    }

    @PostMapping("/signup/complete")
    Map<String, String> completeSignup(@Valid @RequestBody SetPasswordRequest body, HttpServletRequest request) {
        return Map.of("email", auth.completeSignup(body.token(), body.password(), ClientIp.of(request)));
    }

    @PostMapping("/login")
    Map<String, String> login(@Valid @RequestBody LoginRequest body, HttpServletRequest request, HttpServletResponse response) {
        CurrentUser user = auth.login(body.email(), body.password(), ClientIp.of(request));
        sessions.start(user, request, response);
        return Map.of("email", user.email());
    }

    @PostMapping("/logout")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    void logout(@AuthenticationPrincipal CurrentUser me, HttpServletRequest request, HttpServletResponse response) {
        if (me != null) audit.record(Event.LOGOUT, me.id(), ClientIp.of(request));
        sessions.end(request, response);
    }

    @PostMapping("/password/forgot")
    @ResponseStatus(HttpStatus.ACCEPTED)
    Map<String, String> forgot(@Valid @RequestBody EmailRequest body, HttpServletRequest request) {
        auth.requestReset(body.email(), ClientIp.of(request));
        return Map.of("message", CHECK_INBOX);
    }

    @PostMapping("/password/reset")
    Map<String, String> reset(@Valid @RequestBody SetPasswordRequest body, HttpServletRequest request) {
        return Map.of("email", auth.completeReset(body.token(), body.password(), ClientIp.of(request)));
    }
}
