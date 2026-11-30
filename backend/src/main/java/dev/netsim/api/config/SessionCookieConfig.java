package dev.netsim.api.config;

import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.session.web.http.CookieSerializer;
import org.springframework.session.web.http.DefaultCookieSerializer;

/**
 * The session cookie, configured explicitly so that tests check exactly what production sends
 * (Spring Boot's server.servlet.session.cookie.* only applies when an embedded server runs).
 *
 * <ul>
 * <li>{@code HttpOnly}: JavaScript can't read it, so even an XSS bug can't steal the session.</li>
 * <li>{@code Secure}: only sent over HTTPS.</li>
 * <li>{@code SameSite=Lax}: not sent on cross-site POSTs (a second layer under the CSRF tokens).</li>
 * <li>{@code __Host-} prefix, {@code Path=/}, no {@code Domain}: only this exact host can set it.</li>
 * </ul>
 */
@Configuration(proxyBeanMethods = false)
class SessionCookieConfig {

    @Bean
    CookieSerializer cookieSerializer(NetsimProperties props) {
        DefaultCookieSerializer serializer = new DefaultCookieSerializer();
        serializer.setCookieName(props.session().cookieName());
        serializer.setUseHttpOnlyCookie(true);
        serializer.setUseSecureCookie(props.session().cookieSecure());
        serializer.setSameSite("Lax");
        serializer.setCookiePath("/");
        return serializer;
    }
}
