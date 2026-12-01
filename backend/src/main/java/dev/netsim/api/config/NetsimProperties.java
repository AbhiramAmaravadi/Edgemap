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

    public record Mail(String mode, String from) {}

    public record BreachCheck(boolean enabled) {}

    public record Session(Duration absoluteTimeout, String cookieName, boolean cookieSecure) {}

    public record Designs(int maxBytes, int maxCount) {}

    public record Request(long maxBodyBytes) {}

    public record Csrf(boolean cookieSecure, String cookieName) {}

    /** See {@link dev.netsim.api.web.OriginGuardFilter}. */
    public record Origin(String secret, boolean required) {}
}
