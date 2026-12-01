package dev.netsim.api.config;

import java.time.Duration;

import org.springframework.boot.context.properties.ConfigurationProperties;

/** Typed view of the {@code netsim.*} settings in application.properties. */
@ConfigurationProperties("netsim")
public record NetsimProperties(
        String baseUrl,
        Mail mail,
        BreachCheck breachCheck,
        Session session,
        Designs designs,
        Request request,
        Csrf csrf,
        Origin origin) {

    /** {@code apiKey} is a secret, so it is left out of {@code toString()}. */
    public record Mail(String mode, String from, String provider, String apiKey) {
        @Override
        public String toString() {
            return "Mail[mode=" + mode + ", from=" + from + ", provider=" + provider + ", apiKey=" + (apiKey == null || apiKey.isBlank() ? "unset" : "***") + "]";
        }
    }

    public record BreachCheck(boolean enabled) {}

    public record Session(Duration absoluteTimeout, String cookieName, boolean cookieSecure) {}

    public record Designs(int maxBytes, int maxCount) {}

    public record Request(long maxBodyBytes) {}

    public record Csrf(boolean cookieSecure, String cookieName) {}

    /** See {@link dev.netsim.api.web.OriginGuardFilter}. */
    public record Origin(String secret, boolean required, String clientIpHeader, boolean debugHeaders) {

        /** The secret stays out of {@code toString()}. */
        @Override
        public String toString() {
            return "Origin[secret=" + (secret == null || secret.isBlank() ? "unset" : "***") + ", required=" + required
                    + ", clientIpHeader=" + clientIpHeader + ", debugHeaders=" + debugHeaders + "]";
        }
    }
}
