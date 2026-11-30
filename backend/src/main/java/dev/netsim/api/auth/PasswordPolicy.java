package dev.netsim.api.auth;

import java.io.BufferedReader;
import java.io.IOException;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.nio.charset.StandardCharsets;
import java.util.Locale;
import java.util.Set;
import java.util.stream.Collectors;

import org.springframework.stereotype.Component;

import dev.netsim.api.web.ApiException;

/**
 * Password rules, following NIST SP 800-63B: a length minimum, a block list of common and breached
 * passwords, and <b>no</b> composition rules ("one uppercase, one symbol ..."), which only push
 * people towards predictable patterns like {@code Password1!}.
 */
@Component
public class PasswordPolicy {

    public static final int MIN_LENGTH = 12;
    /** Long enough for any passphrase, short enough that hashing it can't be used to tie up the CPU. */
    public static final int MAX_LENGTH = 128;

    private final BreachedPasswordChecker breached;
    private final Set<String> common;

    public PasswordPolicy(BreachedPasswordChecker breached) {
        this.breached = breached;
        this.common = loadCommonPasswords();
    }

    /** Throws a 400 with a helpful message if the password is not acceptable for this email. */
    public void check(String password, String email) {
        if (password == null) throw weak("Choose a password.");
        int length = password.codePointCount(0, password.length());
        if (length < MIN_LENGTH) throw weak("Use at least " + MIN_LENGTH + " characters. A few random words make a strong passphrase.");
        if (length > MAX_LENGTH) throw weak("Use at most " + MAX_LENGTH + " characters.");

        String lower = password.toLowerCase(Locale.ROOT);
        if (password.codePoints().distinct().count() < 4) throw weak("Use more than a few different characters.");
        if (common.contains(lower)) throw weak("That password is too common. Try a few random words instead.");

        String local = email == null ? "" : email.toLowerCase(Locale.ROOT).split("@", 2)[0];
        if (local.length() >= 4 && lower.contains(local)) throw weak("Don't include your email address in your password.");

        if (breached.isBreached(password)) {
            throw weak("This password has appeared in a data breach, so attackers try it first. Please choose another one.");
        }
    }

    private static ApiException weak(String message) {
        return ApiException.badRequest("weak-password", message);
    }

    private static Set<String> loadCommonPasswords() {
        try (InputStream in = PasswordPolicy.class.getResourceAsStream("/common-passwords.txt")) {
            if (in == null) throw new IllegalStateException("common-passwords.txt is missing");
            return new BufferedReader(new InputStreamReader(in, StandardCharsets.UTF_8)).lines()
                    .map(String::trim)
                    .filter(l -> !l.isEmpty() && !l.startsWith("#"))
                    .map(l -> l.toLowerCase(Locale.ROOT))
                    .collect(Collectors.toUnmodifiableSet());
        }
        catch (IOException ex) {
            throw new IllegalStateException(ex);
        }
    }
}
