package dev.netsim.api.auth;

import static org.assertj.core.api.Assertions.assertThat;

import org.junit.jupiter.api.Test;

/** Offline tests of the k-anonymity logic; no network calls. */
class HibpBreachedPasswordCheckerTest {

    @Test
    void hashesLikeTheApiExpects() {
        // Well-known SHA-1 of "password"; only the first 5 characters would be sent.
        assertThat(HibpBreachedPasswordChecker.sha1Hex("password")).isEqualTo("5BAA61E4C9B93F3F0682250B6CF8331B7EE68FD8");
    }

    @Test
    void findsSuffixInRangeResponseAndIgnoresPadding() {
        String body = "0018A45C4D1DEF81644B54AB7F969B88D65:1\r\n1E4C9B93F3F0682250B6CF8331B7EE68FD8:9659365\r\nAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA:0";
        assertThat(HibpBreachedPasswordChecker.containsSuffix(body, "1E4C9B93F3F0682250B6CF8331B7EE68FD8")).isTrue();
        assertThat(HibpBreachedPasswordChecker.containsSuffix(body, "AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA")).isFalse();
        assertThat(HibpBreachedPasswordChecker.containsSuffix(body, "BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB")).isFalse();
    }
}
