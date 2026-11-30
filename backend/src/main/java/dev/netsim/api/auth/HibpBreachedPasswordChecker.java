package dev.netsim.api.auth;

import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.time.Duration;
import java.util.HexFormat;
import java.util.Locale;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

/**
 * Checks passwords against Have I Been Pwned's Pwned Passwords range API using k-anonymity:
 * we send only the first 5 hex characters of the password's SHA-1 hash, get back every breached
 * hash suffix with that prefix (hundreds), and compare locally. The password, and even its full
 * hash, never leave this server. {@code Add-Padding} makes every response a similar size, so
 * someone watching the traffic cannot guess the prefix from the response length.
 *
 * <p>SHA-1 is used only because that is what the API is keyed by. It is not used to store passwords
 * (that is Argon2id).
 *
 * <p>If the API is unreachable we <b>fail open</b> (allow the password) and log a warning, so an
 * outage at HIBP cannot stop people from signing up. The length rules and the local common-password
 * list still apply.
 */
public class HibpBreachedPasswordChecker implements BreachedPasswordChecker {

    private static final Logger log = LoggerFactory.getLogger(HibpBreachedPasswordChecker.class);
    private static final URI API = URI.create("https://api.pwnedpasswords.com/range/");

    private final HttpClient http = HttpClient.newBuilder()
            .connectTimeout(Duration.ofSeconds(2))
            .followRedirects(HttpClient.Redirect.NEVER)
            .build();

    @Override
    public boolean isBreached(String password) {
        String hash = sha1Hex(password);
        String prefix = hash.substring(0, 5);
        try {
            HttpRequest request = HttpRequest.newBuilder(API.resolve(prefix))
                    .timeout(Duration.ofSeconds(3))
                    .header("Add-Padding", "true")
                    .header("User-Agent", "netsim-api")
                    .GET()
                    .build();
            HttpResponse<String> response = http.send(request, HttpResponse.BodyHandlers.ofString());
            if (response.statusCode() != 200) {
                log.warn("Pwned Passwords API returned HTTP {}; skipping breach check", response.statusCode());
                return false;
            }
            return containsSuffix(response.body(), hash.substring(5));
        }
        catch (InterruptedException ex) {
            Thread.currentThread().interrupt();
            return false;
        }
        catch (Exception ex) {
            log.warn("Pwned Passwords API unreachable ({}); skipping breach check", ex.getClass().getSimpleName());
            return false;
        }
    }

    /** Parses the API's "SUFFIX:COUNT" lines. Padding entries have a count of 0 and don't match. */
    static boolean containsSuffix(String body, String suffix) {
        for (String line : body.split("\r?\n")) {
            int colon = line.indexOf(':');
            if (colon < 0) continue;
            if (line.substring(0, colon).trim().equalsIgnoreCase(suffix)) {
                String count = line.substring(colon + 1).trim();
                return !count.isEmpty() && !count.equals("0");
            }
        }
        return false;
    }

    static String sha1Hex(String s) {
        try {
            byte[] digest = MessageDigest.getInstance("SHA-1").digest(s.getBytes(StandardCharsets.UTF_8));
            return HexFormat.of().formatHex(digest).toUpperCase(Locale.ROOT);
        }
        catch (NoSuchAlgorithmException ex) {
            throw new IllegalStateException(ex);
        }
    }
}
