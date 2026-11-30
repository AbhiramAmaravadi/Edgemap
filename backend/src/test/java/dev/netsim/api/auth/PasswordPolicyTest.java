package dev.netsim.api.auth;

import static org.assertj.core.api.Assertions.assertThatCode;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import org.junit.jupiter.api.Test;

import dev.netsim.api.web.ApiException;

/** Unit tests: no Spring, no database. */
class PasswordPolicyTest {

    private final PasswordPolicy policy = new PasswordPolicy(pw -> pw.contains("breached"));

    @Test
    void acceptsLongPassphrasesWithoutCompositionRules() {
        assertThatCode(() -> policy.check("all lowercase words here", "me@example.com")).doesNotThrowAnyException();
        assertThatCode(() -> policy.check("ünïcödé pässphrase ✓", "me@example.com")).doesNotThrowAnyException();
    }

    @Test
    void rejectsShortRepetitiveCommonPersonalAndBreached() {
        for (String bad : new String[] { "elevenchars", "aaaaaaaaaaaaaaaa", "abababababab", "Password1234", "QWERTYUIOP123",
                "grace.hopper.rocks", "this one was breached" }) {
            assertThatThrownBy(() -> policy.check(bad, "grace.hopper@example.com")).as(bad).isInstanceOf(ApiException.class);
        }
    }

    @Test
    void lengthCountsCharactersNotBytes() {
        assertThatCode(() -> policy.check("🐙🦊🐢🦉🐝🐳🌵🍄🌙⭐🔥🌊", "me@example.com")).doesNotThrowAnyException();
        assertThatThrownBy(() -> policy.check("x".repeat(129) + "yz", "me@example.com")).isInstanceOf(ApiException.class);
    }
}
