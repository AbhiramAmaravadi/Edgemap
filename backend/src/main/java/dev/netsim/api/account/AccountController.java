package dev.netsim.api.account;

import java.time.Instant;
import java.util.List;

import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;

import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

import dev.netsim.api.audit.AuditLog;
import dev.netsim.api.audit.AuditLog.Event;
import dev.netsim.api.auth.AuthService;
import dev.netsim.api.auth.CurrentUser;
import dev.netsim.api.auth.PasswordPolicy;
import dev.netsim.api.auth.SessionService;
import dev.netsim.api.design.DesignRepository;
import dev.netsim.api.design.DesignRepository.Design;
import dev.netsim.api.user.User;
import dev.netsim.api.user.UserRepository;
import dev.netsim.api.web.ApiException;
import dev.netsim.api.web.ClientIp;

/** The logged-in user's own account: who am I, change password, export my data, delete my account. */
@RestController
@RequestMapping("/api/me")
public class AccountController {

    private final UserRepository users;
    private final DesignRepository designs;
    private final AuthService auth;
    private final SessionService sessions;
    private final AuditLog audit;

    public AccountController(UserRepository users, DesignRepository designs, AuthService auth, SessionService sessions, AuditLog audit) {
        this.users = users;
        this.designs = designs;
        this.auth = auth;
        this.sessions = sessions;
        this.audit = audit;
    }

    public record Me(String email, Instant createdAt) {}

    public record Export(Me account, List<Design> designs) {}

    public record ChangePasswordRequest(
            @NotNull(message = "Enter your current password.") @Size(max = PasswordPolicy.MAX_LENGTH) String currentPassword,
            @NotNull(message = "Choose a new password.") @Size(max = PasswordPolicy.MAX_LENGTH, message = "Password is too long.") String newPassword) {

        @Override
        public String toString() {
            return "ChangePasswordRequest[***]";
        }
    }

    public record ConfirmPasswordRequest(@NotNull(message = "Enter your password.") @Size(max = PasswordPolicy.MAX_LENGTH) String password) {

        @Override
        public String toString() {
            return "ConfirmPasswordRequest[***]";
        }
    }

    @GetMapping
    Me me(@AuthenticationPrincipal CurrentUser me) {
        User user = load(me);
        return new Me(user.email(), user.createdAt());
    }

    /** Changes the password, logs out every other device and gives this session a new ID. */
    @PostMapping("/password")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    void changePassword(@AuthenticationPrincipal CurrentUser me, @Valid @RequestBody ChangePasswordRequest body, HttpServletRequest request) {
        String ip = ClientIp.of(request);
        User user = auth.verifyPassword(me, body.currentPassword(), ip);
        auth.changePassword(user, body.newPassword(), ip);
        sessions.endOthers(me.id(), request);
    }

    /** Everything we store about you, as a JSON download (GDPR right of access / portability). */
    @GetMapping("/export")
    ResponseEntity<Export> export(@AuthenticationPrincipal CurrentUser me) {
        User user = load(me);
        Export export = new Export(new Me(user.email(), user.createdAt()), designs.list(me.id()));
        return ResponseEntity.ok()
                .header(HttpHeaders.CONTENT_DISPOSITION, "attachment; filename=\"netsim-export.json\"")
                .body(export);
    }

    /** Deletes the account and all its designs, and ends every session (GDPR right to erasure). */
    @DeleteMapping
    @ResponseStatus(HttpStatus.NO_CONTENT)
    void delete(@AuthenticationPrincipal CurrentUser me, @Valid @RequestBody ConfirmPasswordRequest body,
            HttpServletRequest request, HttpServletResponse response) {
        String ip = ClientIp.of(request);
        auth.verifyPassword(me, body.password(), ip);
        users.delete(me.id());
        audit.record(Event.ACCOUNT_DELETED, me.id(), ip);
        sessions.endAll(me.id());
        sessions.end(request, response);
    }

    private User load(CurrentUser me) {
        return users.findById(me.id())
                .orElseThrow(() -> new ApiException(HttpStatus.UNAUTHORIZED, "not-logged-in", "Please log in again."));
    }
}
