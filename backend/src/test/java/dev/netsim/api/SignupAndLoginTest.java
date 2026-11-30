package dev.netsim.api;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.Arrays;

import org.junit.jupiter.api.Test;

import dev.netsim.api.support.ApiClient;
import dev.netsim.api.support.ApiClient.Response;
import dev.netsim.api.support.IntegrationTest;
import dev.netsim.api.support.Mailbox.Mail;

/** Sign-up, login and the "don't reveal who has an account" rules. */
class SignupAndLoginTest extends IntegrationTest {

    static final String PASSWORD = "correct mango kayak drift";

    @Test
    void signupIsEmailFirstThenPasswordThenLogin() throws Exception {
        String email = uniqueEmail("ada");
        ApiClient c = client();

        c.post("/api/auth/signup", ApiClient.json("email", email)).expectStatus(202);
        assertThat(count("SELECT count(*) FROM users WHERE email = '" + email + "'"))
                .as("no account exists before the email is proven").isZero();

        Mail mail = mailbox.await(email);
        assertThat(mail.subject()).contains("Finish creating");
        c.post("/api/auth/signup/complete", ApiClient.json("token", mail.token("signup"), "password", PASSWORD)).expectStatus(200);

        c.post("/api/auth/login", ApiClient.json("email", email.toUpperCase(), "password", PASSWORD)).expectStatus(200);
        assertThat(c.get("/api/me").expectStatus(200).json().path("email").asString()).isEqualTo(email);
    }

    @Test
    void passwordIsStoredAsArgon2idHashOnly() throws Exception {
        String email = uniqueEmail("hash");
        createAccount(email, PASSWORD);
        String hash = jdbc.sql("SELECT password_hash FROM users WHERE email = :e").param("e", email).query(String.class).single();
        assertThat(hash).startsWith("$argon2id$v=19$m=19456,t=2,p=1$").doesNotContain(PASSWORD);
    }

    @Test
    void signupAnswerIsIdenticalForNewAndExistingEmails() throws Exception {
        String existing = uniqueEmail("taken");
        createAccount(existing, PASSWORD);
        String fresh = uniqueEmail("fresh");

        Response a = client().post("/api/auth/signup", ApiClient.json("email", existing)).expectStatus(202);
        Response b = client().post("/api/auth/signup", ApiClient.json("email", fresh)).expectStatus(202);
        assertThat(a.body()).isEqualTo(b.body());

        // The real owner learns about it privately, with a way back in.
        Mail notice = mailbox.await(existing);
        assertThat(notice.subject()).contains("already have");
        client().post("/api/auth/password/reset", ApiClient.json("token", notice.token("reset"), "password", "a brand new passphrase"))
                .expectStatus(200);
    }

    @Test
    void signupLinkWorksOnceAndExpires() throws Exception {
        String email = uniqueEmail("once");
        client().post("/api/auth/signup", ApiClient.json("email", email)).expectStatus(202);
        String token = mailbox.await(email).token("signup");
        client().post("/api/auth/signup/complete", ApiClient.json("token", token, "password", PASSWORD)).expectStatus(200);
        Response again = client().post("/api/auth/signup/complete", ApiClient.json("token", token, "password", PASSWORD)).expectStatus(400);
        assertThat(again.code()).isEqualTo("invalid-link");

        String other = uniqueEmail("late");
        client().post("/api/auth/signup", ApiClient.json("email", other)).expectStatus(202);
        String late = mailbox.await(other).token("signup");
        jdbc.sql("UPDATE one_time_tokens SET expires_at = now() - interval '1 minute'").update();
        client().post("/api/auth/signup/complete", ApiClient.json("token", late, "password", PASSWORD)).expectStatus(400);
    }

    @Test
    void tokensAreStoredHashed() throws Exception {
        String email = uniqueEmail("tok");
        client().post("/api/auth/signup", ApiClient.json("email", email)).expectStatus(202);
        String token = mailbox.await(email).token("signup");
        String stored = jdbc.sql("SELECT token_hash FROM one_time_tokens WHERE email = :e").param("e", email).query(String.class).single();
        assertThat(stored).hasSize(64).isNotEqualTo(token).doesNotContain(token);
    }

    @Test
    void weakPasswordsAreRejectedWithoutBurningTheLink() throws Exception {
        String email = uniqueEmail("weakling");
        client().post("/api/auth/signup", ApiClient.json("email", email)).expectStatus(202);
        String token = mailbox.await(email).token("signup");

        String containsEmail = email.split("@")[0] + "-forever";
        for (String weak : new String[] { "short", "password1234", "aaaaaaaaaaaaaaaa", containsEmail, "i-got-pwned-again", "x".repeat(129) }) {
            Response r = client().post("/api/auth/signup/complete", ApiClient.json("token", token, "password", weak)).expectStatus(400);
            assertThat(r.code()).as(weak).isIn("weak-password", "invalid-input");
        }
        client().post("/api/auth/signup/complete", ApiClient.json("token", token, "password", PASSWORD)).expectStatus(200);
    }

    @Test
    void loginFailureIsTheSameForUnknownEmailAndWrongPassword() throws Exception {
        String email = uniqueEmail("bob");
        createAccount(email, PASSWORD);

        Response unknown = client().post("/api/auth/login", ApiClient.json("email", uniqueEmail("nobody"), "password", PASSWORD)).expectStatus(401);
        Response wrong = client().post("/api/auth/login", ApiClient.json("email", email, "password", "not the password!")).expectStatus(401);
        assertThat(unknown.body()).isEqualTo(wrong.body());
        assertThat(unknown.json().path("detail").asString()).isEqualTo("Incorrect email or password.");
    }

    @Test
    void loginFailureTakesSimilarTimeForUnknownEmailAndWrongPassword() throws Exception {
        String email = uniqueEmail("timing");
        createAccount(email, PASSWORD);
        ApiClient c = client();
        c.post("/api/auth/login", ApiClient.json("email", uniqueEmail("warmup"), "password", "x")); // warm up the dummy hash

        long[] unknown = new long[5];
        long[] wrong = new long[5];
        for (int i = 0; i < 5; i++) {
            unknown[i] = timed(c, uniqueEmail("ghost"));
            wrong[i] = timed(c, email);
        }
        Arrays.sort(unknown);
        Arrays.sort(wrong);
        // Without the dummy Argon2 check, unknown emails answer ~10x faster. Allow generous noise.
        assertThat((double) unknown[2] / wrong[2]).isBetween(0.5, 2.0);
    }

    @Test
    void repeatedFailuresForOneAccountAreRateLimited() throws Exception {
        String email = uniqueEmail("target");
        createAccount(email, PASSWORD);
        for (int i = 0; i < 10; i++) {
            client().fromIp("198.51.100." + i).post("/api/auth/login", ApiClient.json("email", email, "password", "guess number " + i)).expectStatus(401);
        }
        // Even the right password is refused for now, from yet another IP: guessing has to stop.
        Response r = client().fromIp("198.51.100.99").post("/api/auth/login", ApiClient.json("email", email, "password", PASSWORD)).expectStatus(429);
        assertThat(r.raw().getHeader("Retry-After")).isNotBlank();
        assertThat(count("SELECT count(*) FROM audit_events WHERE event = 'LOGIN_RATE_LIMITED'")).isPositive();
    }

    @Test
    void manyLoginsFromOneIpAreRateLimited() throws Exception {
        ApiClient c = client().fromIp("192.0.2.77");
        for (int i = 0; i < 20; i++) {
            c.post("/api/auth/login", ApiClient.json("email", uniqueEmail("spray"), "password", PASSWORD)).expectStatus(401);
        }
        c.post("/api/auth/login", ApiClient.json("email", uniqueEmail("spray"), "password", PASSWORD)).expectStatus(429);
    }

    @Test
    void emailsToOneAddressAreRateLimited() throws Exception {
        String email = uniqueEmail("inbox");
        for (int i = 0; i < 3; i++) {
            client().fromIp("192.0.2." + i).post("/api/auth/signup", ApiClient.json("email", email)).expectStatus(202);
        }
        client().fromIp("192.0.2.50").post("/api/auth/signup", ApiClient.json("email", email)).expectStatus(429);
    }

    @Test
    void auditLogRecordsEventsWithoutSecrets() throws Exception {
        String email = uniqueEmail("audit");
        createAccount(email, PASSWORD);
        client().post("/api/auth/login", ApiClient.json("email", email, "password", "wrong wrong wrong")).expectStatus(401);
        loggedIn(email, PASSWORD);
        String all = String.join("|", jdbc.sql("SELECT event || ' ' || coalesce(user_id::text,'') || ' ' || coalesce(ip,'') FROM audit_events")
                .query(String.class).list());
        assertThat(all).contains("SIGNUP_COMPLETED", "LOGIN_FAILED", "LOGIN_OK").doesNotContain(email, PASSWORD);
    }

    private long timed(ApiClient c, String email) throws Exception {
        long start = System.nanoTime();
        c.post("/api/auth/login", ApiClient.json("email", email, "password", "definitely wrong")).expectStatus(401);
        return System.nanoTime() - start;
    }

    private long count(String sql) {
        return jdbc.sql(sql).query(Long.class).single();
    }
}
