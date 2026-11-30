package dev.netsim.api.auth;

import java.time.Duration;

import org.springframework.stereotype.Component;

import com.github.benmanes.caffeine.cache.Cache;
import com.github.benmanes.caffeine.cache.Caffeine;

import dev.netsim.api.web.ApiException;
import io.github.bucket4j.Bucket;
import io.github.bucket4j.ConsumptionProbe;

/**
 * Token-bucket rate limits (Bucket4j). Each limit has a capacity and refills fully over its period,
 * so "5 per 15 minutes" allows a burst of 5 and then one more every 3 minutes.
 *
 * <p>Buckets live in a bounded cache, so a flood of different keys cannot exhaust memory. They are
 * per server instance: with several instances, move them to Redis or Postgres (Bucket4j supports
 * both) so that limits are shared.
 */
@Component
public class RateLimiter {

    public enum Limit {
        /** Login attempts from one IP: stops one machine from trying many accounts. */
        LOGIN_PER_IP(20, Duration.ofMinutes(15)),
        /** Failed logins for one email: stops slow guessing against one account from many IPs. */
        LOGIN_FAILURES_PER_EMAIL(10, Duration.ofMinutes(15)),
        /** Requests that send email, per IP. */
        EMAIL_PER_IP(10, Duration.ofHours(1)),
        /** Emails to one address: nobody can use us to flood someone's inbox. */
        EMAIL_PER_ADDRESS(3, Duration.ofHours(1)),
        /** Attempts to use a link token, per IP: makes guessing tokens pointless (they are 256-bit anyway). */
        TOKEN_PER_IP(20, Duration.ofMinutes(15)),
        /** Re-entering the current password (change password, delete account), per user. */
        PASSWORD_CHECK_PER_USER(5, Duration.ofMinutes(15));

        final int capacity;
        final Duration period;

        Limit(int capacity, Duration period) {
            this.capacity = capacity;
            this.period = period;
        }
    }

    private final Cache<String, Bucket> buckets = Caffeine.newBuilder()
            .maximumSize(100_000)
            .expireAfterAccess(Duration.ofHours(2))
            .build();

    /** Takes one token, or throws 429 with a Retry-After if the bucket is empty. */
    public void consume(Limit limit, String key) {
        ConsumptionProbe probe = bucket(limit, key).tryConsumeAndReturnRemaining(1);
        if (!probe.isConsumed()) {
            throw ApiException.tooManyRequests(Duration.ofNanos(probe.getNanosToWaitForRefill()));
        }
    }

    /** Throws 429 if the bucket is empty, without taking a token. */
    public void requireCapacity(Limit limit, String key) {
        Bucket bucket = bucket(limit, key);
        if (bucket.getAvailableTokens() < 1) {
            long wait = bucket.estimateAbilityToConsume(1).getNanosToWaitForRefill();
            throw ApiException.tooManyRequests(Duration.ofNanos(wait));
        }
    }

    /** Takes one token if there is one; never throws. */
    public void record(Limit limit, String key) {
        bucket(limit, key).tryConsume(1);
    }

    /** For tests. */
    public void reset() {
        buckets.invalidateAll();
    }

    private Bucket bucket(Limit limit, String key) {
        return buckets.get(limit.name() + ':' + key, k -> Bucket.builder()
                .addLimit(l -> l.capacity(limit.capacity).refillGreedy(limit.capacity, limit.period))
                .build());
    }
}
