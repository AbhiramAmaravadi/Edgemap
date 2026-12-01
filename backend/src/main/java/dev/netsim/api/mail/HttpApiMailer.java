package dev.netsim.api.mail;

import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.time.Duration;
import java.util.Locale;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

/**
 * Sends email through a provider's HTTPS API instead of SMTP. Many hosts, Render's free plan among
 * them, block outbound SMTP ports (25, 465, 587), but HTTPS on port 443 is always open.
 *
 * <p>Supports Brevo and Resend. Both get the same plain-text email; only the request format and
 * the way the API key is sent differ. The API key is never logged.
 */
final class HttpApiMailer implements Mailer {

    private static final Logger log = LoggerFactory.getLogger(HttpApiMailer.class);
    private static final Duration TIMEOUT = Duration.ofSeconds(10);
    private static final int MAX_LOGGED_ERROR = 300;

    enum Provider {
        BREVO(URI.create("https://api.brevo.com/v3/smtp/email")),
        RESEND(URI.create("https://api.resend.com/emails"));

        final URI endpoint;

        Provider(URI endpoint) {
            this.endpoint = endpoint;
        }

        static Provider parse(String name) {
            String n = name == null ? "" : name.trim().toUpperCase(Locale.ROOT);
            for (Provider p : values()) if (p.name().equals(n)) return p;
            throw new IllegalStateException("netsim.mail.provider must be 'brevo' or 'resend'");
        }

        String label() {
            return name().charAt(0) + name().substring(1).toLowerCase(Locale.ROOT);
        }
    }

    /** The sender, from a setting like {@code Edgemap <no-reply@example.com>} or a bare address. */
    record Sender(String name, String email) {

        private static final Pattern NAMED = Pattern.compile("^\\s*\"?([^\"<]*?)\"?\\s*<([^\\s<>@]+@[^\\s<>@]+)>\\s*$");
        private static final Pattern BARE = Pattern.compile("^\\s*([^\\s<>@\"]+@[^\\s<>@\"]+)\\s*$");

        static Sender parse(String from) {
            if (from != null) {
                Matcher m = NAMED.matcher(from);
                if (m.matches()) return new Sender(m.group(1).trim(), m.group(2));
                m = BARE.matcher(from);
                if (m.matches()) return new Sender("", m.group(1));
            }
            throw new IllegalStateException("NETSIM_MAIL_FROM must look like 'Edgemap <you@example.com>'");
        }

        /** The RFC 5322 form, e.g. {@code Edgemap <no-reply@example.com>}. */
        String header() {
            return name.isEmpty() ? email : name + " <" + email + ">";
        }
    }

    private final Provider provider;
    private final URI endpoint;
    private final String apiKey;
    private final Sender from;
    private final HttpClient http;

    HttpApiMailer(String provider, String apiKey, String from) {
        this(Provider.parse(provider), null, apiKey, from);
    }

    /** {@code endpoint} overrides the provider's URL; tests point it at a local server. */
    HttpApiMailer(Provider provider, URI endpoint, String apiKey, String from) {
        if (apiKey == null || apiKey.isBlank()) throw new IllegalStateException("netsim.mail.mode=api needs MAIL_API_KEY");
        this.provider = provider;
        this.endpoint = endpoint != null ? endpoint : provider.endpoint;
        this.apiKey = apiKey.trim();
        this.from = Sender.parse(from);
        this.http = HttpClient.newBuilder()
                .connectTimeout(TIMEOUT)
                .followRedirects(HttpClient.Redirect.NEVER)
                .build();
    }

    @Override
    public void send(String to, String subject, String body) {
        HttpResponse<String> response;
        try {
            response = http.send(request(to, subject, body), HttpResponse.BodyHandlers.ofString());
        }
        catch (InterruptedException ex) {
            Thread.currentThread().interrupt();
            throw new IllegalStateException(provider.label() + " request interrupted", ex);
        }
        catch (java.io.IOException ex) {
            throw new IllegalStateException(provider.label() + " API unreachable", ex);
        }
        int status = response.statusCode();
        if (status < 200 || status > 299) {
            // The provider's error text says what's wrong (bad key, unverified sender, blocked IP...).
            // It never contains our API key.
            String detail = response.body() == null ? "" : response.body().strip();
            if (detail.length() > MAX_LOGGED_ERROR) detail = detail.substring(0, MAX_LOGGED_ERROR) + "…";
            log.error("{} API returned HTTP {}: {}", provider.label(), status, detail);
            throw new IllegalStateException(provider.label() + " API returned HTTP " + status);
        }
    }

    HttpRequest request(String to, String subject, String body) {
        HttpRequest.Builder b = HttpRequest.newBuilder(endpoint)
                .timeout(TIMEOUT)
                .header("Content-Type", "application/json")
                .header("Accept", "application/json")
                .header("User-Agent", "edgemap-api");
        if (provider == Provider.BREVO) b.header("api-key", apiKey);
        else b.header("Authorization", "Bearer " + apiKey);
        return b.POST(HttpRequest.BodyPublishers.ofString(json(to, subject, body))).build();
    }

    String json(String to, String subject, String body) {
        return switch (provider) {
            case BREVO -> "{\"sender\":{" + (from.name().isEmpty() ? "" : "\"name\":" + quote(from.name()) + ",")
                    + "\"email\":" + quote(from.email()) + "},"
                    + "\"to\":[{\"email\":" + quote(to) + "}],"
                    + "\"subject\":" + quote(subject) + ","
                    + "\"textContent\":" + quote(body) + "}";
            case RESEND -> "{\"from\":" + quote(from.header()) + ","
                    + "\"to\":[" + quote(to) + "],"
                    + "\"subject\":" + quote(subject) + ","
                    + "\"text\":" + quote(body) + "}";
        };
    }

    /** A JSON string literal. Escapes quotes, backslashes and every control character. */
    static String quote(String s) {
        StringBuilder b = new StringBuilder(s.length() + 16).append('"');
        for (int i = 0; i < s.length(); i++) {
            char c = s.charAt(i);
            switch (c) {
                case '"' -> b.append("\\\"");
                case '\\' -> b.append("\\\\");
                case '\n' -> b.append("\\n");
                case '\r' -> b.append("\\r");
                case '\t' -> b.append("\\t");
                default -> {
                    if (c < 0x20) b.append(String.format("\\u%04x", (int) c));
                    else b.append(c);
                }
            }
        }
        return b.append('"').toString();
    }
}
