package dev.netsim.api.config;

import java.io.IOException;

import jakarta.servlet.DispatcherType;
import jakarta.servlet.http.HttpServletResponse;

import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.security.config.annotation.web.builders.HttpSecurity;
import org.springframework.security.config.annotation.web.configuration.EnableWebSecurity;
import org.springframework.security.config.http.SessionCreationPolicy;
import org.springframework.security.core.userdetails.UserDetailsService;
import org.springframework.security.core.userdetails.UsernameNotFoundException;
import org.springframework.security.crypto.argon2.Argon2PasswordEncoder;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.security.web.SecurityFilterChain;
import org.springframework.security.web.context.HttpSessionSecurityContextRepository;
import org.springframework.security.web.context.SecurityContextHolderFilter;
import org.springframework.security.web.context.SecurityContextRepository;
import org.springframework.security.web.csrf.CookieCsrfTokenRepository;
import org.springframework.security.web.csrf.CsrfException;
import org.springframework.security.web.csrf.CsrfTokenRequestAttributeHandler;
import org.springframework.security.web.header.writers.ReferrerPolicyHeaderWriter.ReferrerPolicy;

import dev.netsim.api.auth.BreachedPasswordChecker;
import dev.netsim.api.auth.HibpBreachedPasswordChecker;

/**
 * The security rules for the whole API, in one place.
 *
 * <ul>
 * <li>Only {@code /api/auth/**} and the health check are public. Everything else under
 * {@code /api} needs a session, and any other path is denied.</li>
 * <li>CSRF: double-submit cookie. The server sets {@code XSRF-TOKEN}; our frontend copies it into an
 * {@code X-XSRF-TOKEN} header. Another site can make the browser send our cookies, but it cannot read
 * them, so it cannot produce the header.</li>
 * <li>No form login, no HTTP Basic, no redirects: a JSON API answers 401/403 with problem+json.</li>
 * </ul>
 */
@Configuration(proxyBeanMethods = false)
@EnableWebSecurity
public class SecurityConfig {

    /**
     * Argon2id with the OWASP Password Storage Cheat Sheet baseline: 19 MiB of memory, 2 iterations,
     * 1 lane, a 16-byte random salt and a 32-byte hash. If these are raised later, existing hashes are
     * upgraded automatically at the user's next login.
     */
    @Bean
    PasswordEncoder passwordEncoder() {
        return new Argon2PasswordEncoder(16, 32, 1, 19 * 1024, 2);
    }

    @Bean
    BreachedPasswordChecker breachedPasswordChecker(NetsimProperties props) {
        return props.breachCheck().enabled() ? new HibpBreachedPasswordChecker() : password -> false;
    }

    @Bean
    SecurityContextRepository securityContextRepository() {
        return new HttpSessionSecurityContextRepository();
    }

    @Bean
    CookieCsrfTokenRepository csrfTokenRepository(NetsimProperties props) {
        // Must be readable by our JavaScript (that's how the double-submit works), so not HttpOnly.
        // The __Host- prefix (production) stops a sibling subdomain from planting its own token cookie,
        // which is the classic way around double-submit CSRF protection.
        CookieCsrfTokenRepository repo = CookieCsrfTokenRepository.withHttpOnlyFalse();
        repo.setCookieName(props.csrf().cookieName());
        repo.setCookieCustomizer(c -> c.secure(props.csrf().cookieSecure()).sameSite("Strict").path("/"));
        return repo;
    }

    /** Logins go through AuthService, never through Spring's form login, so this finds nobody. */
    @Bean
    UserDetailsService noUserDetailsService() {
        return username -> {
            throw new UsernameNotFoundException("Logins are handled by AuthService");
        };
    }

    @Bean
    SecurityFilterChain apiSecurity(HttpSecurity http, SecurityContextRepository contexts,
            CookieCsrfTokenRepository csrfTokens, NetsimProperties props) throws Exception {
        // Plain handler (no per-request masking): the frontend sends the raw cookie value back.
        CsrfTokenRequestAttributeHandler csrfHandler = new CsrfTokenRequestAttributeHandler();
        csrfHandler.setCsrfRequestAttributeName(null);

        http
            .securityContext(c -> c.securityContextRepository(contexts))
            .csrf(c -> c.csrfTokenRepository(csrfTokens).csrfTokenRequestHandler(csrfHandler))
            .authorizeHttpRequests(a -> a
                .dispatcherTypeMatchers(DispatcherType.ERROR).permitAll()
                .requestMatchers("/error").permitAll()
                .requestMatchers("/api/auth/**").permitAll()
                .requestMatchers("/actuator/health", "/actuator/health/**").permitAll()
                .requestMatchers("/api/**").authenticated()
                .anyRequest().denyAll())
            .exceptionHandling(e -> e
                .authenticationEntryPoint((req, res, ex) -> problem(res, 401, "not-logged-in", "Please log in."))
                .accessDeniedHandler((req, res, ex) -> {
                    if (ex instanceof CsrfException) problem(res, 403, "csrf", "Your session token is missing or out of date. Please try again.");
                    else problem(res, 403, "forbidden", "You don't have access to this.");
                }))
            .sessionManagement(s -> s.sessionCreationPolicy(SessionCreationPolicy.IF_REQUIRED))
            .formLogin(f -> f.disable())
            .httpBasic(b -> b.disable())
            .logout(l -> l.disable())
            .requestCache(r -> r.disable())
            .headers(h -> h
                // The API only returns JSON, so it needs no scripts, styles or frames at all.
                .contentSecurityPolicy(c -> c.policyDirectives("default-src 'none'; frame-ancestors 'none'"))
                .referrerPolicy(r -> r.policy(ReferrerPolicy.NO_REFERRER)))
            .addFilterBefore(new AbsoluteSessionTimeoutFilter(props.session().absoluteTimeout()), SecurityContextHolderFilter.class);
        return http.build();
    }

    private static void problem(HttpServletResponse res, int status, String code, String message) throws IOException {
        res.setStatus(status);
        res.setContentType("application/problem+json");
        res.getWriter().write("{\"status\":" + status + ",\"code\":\"" + code + "\",\"detail\":\"" + message + "\"}");
    }
}
