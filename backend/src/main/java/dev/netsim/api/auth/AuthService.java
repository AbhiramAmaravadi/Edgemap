package dev.netsim.api.auth;

import java.util.Optional;
import java.util.UUID;

import org.springframework.http.HttpStatus;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import dev.netsim.api.audit.AuditLog;
import dev.netsim.api.audit.AuditLog.Event;
import dev.netsim.api.auth.RateLimiter.Limit;
import dev.netsim.api.mail.AccountEmails;
import dev.netsim.api.user.User;
import dev.netsim.api.user.UserRepository;
import dev.netsim.api.web.ApiException;

/**
 * Sign-up, login and password reset.
 *
 * <p><b>Sign-up is email-first.</b> {@link #requestSignup} only takes an email and sends a link;
 * the password is chosen on the page the link opens ({@link #completeSignup}). So no account (and
 * no password) exists until someone proves they own the address. This blocks "account
 * pre-hijacking", where an attacker signs up with your email and their password first and waits for
 * you to verify it.
 *
 * <p><b>No account enumeration.</b> Sign-up and "forgot password" give the same answer whether or not
 * the email is registered, and login gives one error for "no such user" and "wrong password", after
 * the same Argon2 work.
 */
@Service
public class AuthService {

    public static final String BAD_LOGIN = "Incorrect email or password.";
    public static final String BAD_LINK = "This link is invalid or has expired. Please request a new one.";

    private final UserRepository users;
    private final PasswordEncoder encoder;
    private final PasswordPolicy policy;
    private final OneTimeTokenService tokens;
    private final AccountEmails emails;
    private final RateLimiter limiter;
    private final AuditLog audit;
    private final SessionService sessions;

    /** Hash of a random password, checked when the email is unknown so failures take the same time. */
    private volatile String dummyHash;

    public AuthService(UserRepository users, PasswordEncoder encoder, PasswordPolicy policy, OneTimeTokenService tokens,
            AccountEmails emails, RateLimiter limiter, AuditLog audit, SessionService sessions) {
        this.users = users;
        this.encoder = encoder;
        this.policy = policy;
        this.tokens = tokens;
        this.emails = emails;
        this.limiter = limiter;
        this.audit = audit;
        this.sessions = sessions;
    }

    /** Step 1 of sign-up. Always "check your inbox", whether or not the email is registered. */
    public void requestSignup(String rawEmail, String ip) {
        String email = UserRepository.normalizeEmail(rawEmail);
        limiter.consume(Limit.EMAIL_PER_IP, ip);
        limiter.consume(Limit.EMAIL_PER_ADDRESS, email);
        Optional<User> existing = users.findByEmail(email);
        if (existing.isPresent()) {
            // Tell the real owner, privately, instead of telling the requester "already registered".
            emails.sendAlreadyRegistered(email, tokens.issueReset(existing.get().id()));
            audit.record(Event.SIGNUP_EXISTING_EMAIL, existing.get().id(), ip);
        }
        else {
            emails.sendSignupLink(email, tokens.issueSignup(email));
            audit.record(Event.SIGNUP_REQUESTED, null, ip);
        }
    }

    /** Step 2 of sign-up: the link's token plus the chosen password create the account. */
    @Transactional
    public String completeSignup(String token, String password, String ip) {
        limiter.consume(Limit.TOKEN_PER_IP, ip);
        String email = tokens.peekSignup(token).orElseThrow(AuthService::badLink);
        policy.check(password, email); // before redeeming, so a rejected password doesn't burn the link
        String hash = encoder.encode(password);
        if (!tokens.redeem(token)) throw badLink();
        User user = users.insert(email, hash).orElseThrow(AuthService::badLink); // created meanwhile
        audit.record(Event.SIGNUP_COMPLETED, user.id(), ip);
        return email;
    }

    public CurrentUser login(String rawEmail, String password, String ip) {
        String email = UserRepository.normalizeEmail(rawEmail);
        limiter.consume(Limit.LOGIN_PER_IP, ip);
        try {
            limiter.requireCapacity(Limit.LOGIN_FAILURES_PER_EMAIL, email);
        }
        catch (ApiException ex) {
            audit.record(Event.LOGIN_RATE_LIMITED, null, ip);
            throw ex;
        }

        Optional<User> user = users.findByEmail(email);
        boolean ok;
        if (user.isPresent()) {
            ok = encoder.matches(password, user.get().passwordHash());
        }
        else {
            encoder.matches(password, dummyHash()); // same Argon2 work as a real check, so timing is the same
            ok = false;
        }

        if (!ok) {
            limiter.record(Limit.LOGIN_FAILURES_PER_EMAIL, email);
            audit.record(Event.LOGIN_FAILED, user.map(User::id).orElse(null), ip);
            throw new ApiException(HttpStatus.UNAUTHORIZED, "bad-credentials", BAD_LOGIN);
        }
        User u = user.get();
        if (encoder.upgradeEncoding(u.passwordHash())) {
            users.upgradeHash(u.id(), encoder.encode(password)); // Argon2 settings were raised
        }
        audit.record(Event.LOGIN_OK, u.id(), ip);
        return new CurrentUser(u.id(), u.email());
    }

    /** Always "check your inbox"; an email only goes out if the account exists. */
    public void requestReset(String rawEmail, String ip) {
        String email = UserRepository.normalizeEmail(rawEmail);
        limiter.consume(Limit.EMAIL_PER_IP, ip);
        limiter.consume(Limit.EMAIL_PER_ADDRESS, email);
        users.findByEmail(email).ifPresent(u -> {
            emails.sendResetLink(u.email(), tokens.issueReset(u.id()));
            audit.record(Event.RESET_REQUESTED, u.id(), ip);
        });
    }

    /** Sets a new password from a reset link and logs the account out everywhere. */
    @Transactional
    public String completeReset(String token, String password, String ip) {
        limiter.consume(Limit.TOKEN_PER_IP, ip);
        UUID userId = tokens.peekReset(token).orElseThrow(AuthService::badLink);
        User user = users.findById(userId).orElseThrow(AuthService::badLink);
        policy.check(password, user.email());
        String hash = encoder.encode(password);
        if (!tokens.redeem(token)) throw badLink();
        users.updatePassword(userId, hash);
        tokens.revokeResets(userId);
        sessions.endAll(userId);
        audit.record(Event.PASSWORD_RESET, userId, ip);
        return user.email();
    }

    /** Re-checks the current password before a sensitive change. Rate-limited per user. */
    public User verifyPassword(CurrentUser me, String password, String ip) {
        limiter.consume(Limit.PASSWORD_CHECK_PER_USER, me.getName());
        User user = users.findById(me.id()).orElseThrow(() -> new ApiException(HttpStatus.UNAUTHORIZED, "not-logged-in", "Please log in again."));
        if (password == null || !encoder.matches(password, user.passwordHash())) {
            audit.record(Event.PASSWORD_CHECK_FAILED, me.id(), ip);
            throw ApiException.badRequest("wrong-password", "Your current password is incorrect.");
        }
        return user;
    }

    public void changePassword(User user, String newPassword, String ip) {
        policy.check(newPassword, user.email());
        users.updatePassword(user.id(), encoder.encode(newPassword));
        tokens.revokeResets(user.id());
        audit.record(Event.PASSWORD_CHANGED, user.id(), ip);
        emails.sendPasswordChanged(user.email());
    }

    private String dummyHash() {
        String h = dummyHash;
        if (h == null) {
            h = encoder.encode(UUID.randomUUID().toString());
            dummyHash = h;
        }
        return h;
    }

    private static ApiException badLink() {
        return ApiException.badRequest("invalid-link", BAD_LINK);
    }
}
