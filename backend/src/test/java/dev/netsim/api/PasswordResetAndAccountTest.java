package dev.netsim.api;

import static org.assertj.core.api.Assertions.assertThat;

import org.junit.jupiter.api.Test;

import dev.netsim.api.support.ApiClient;
import dev.netsim.api.support.ApiClient.Response;
import dev.netsim.api.support.IntegrationTest;

/** Password reset, change password, export and account deletion. */
class PasswordResetAndAccountTest extends IntegrationTest {

    static final String OLD = "violet harbor tundra sketch";
    static final String NEW = "copper meadow quartz velvet";

    @Test
    void resetChangesPasswordAndLogsOutEverywhere() throws Exception {
        String email = uniqueEmail("forgetful");
        createAccount(email, OLD);
        ApiClient laptop = loggedIn(email, OLD);

        client().post("/api/auth/password/forgot", ApiClient.json("email", email)).expectStatus(202);
        String token = mailbox.await(email).token("reset");
        client().post("/api/auth/password/reset", ApiClient.json("token", token, "password", NEW)).expectStatus(200);

        laptop.get("/api/me").expectStatus(401);
        client().post("/api/auth/login", ApiClient.json("email", email, "password", OLD)).expectStatus(401);
        loggedIn(email, NEW).get("/api/me").expectStatus(200);

        Response reuse = client().post("/api/auth/password/reset", ApiClient.json("token", token, "password", "yet another passphrase")).expectStatus(400);
        assertThat(reuse.code()).isEqualTo("invalid-link");
    }

    @Test
    void forgotGivesTheSameAnswerForUnknownEmailsAndSendsNothing() throws Exception {
        String known = uniqueEmail("known");
        createAccount(known, OLD);
        String unknown = uniqueEmail("unknown");

        Response a = client().post("/api/auth/password/forgot", ApiClient.json("email", known)).expectStatus(202);
        Response b = client().post("/api/auth/password/forgot", ApiClient.json("email", unknown)).expectStatus(202);
        assertThat(a.body()).isEqualTo(b.body());
        mailbox.await(known);
        mailbox.assertNothingFor(unknown);
    }

    @Test
    void onlyTheNewestResetLinkWorksAndItExpires() throws Exception {
        String email = uniqueEmail("links");
        createAccount(email, OLD);
        client().post("/api/auth/password/forgot", ApiClient.json("email", email)).expectStatus(202);
        String first = mailbox.await(email).token("reset");
        client().post("/api/auth/password/forgot", ApiClient.json("email", email)).expectStatus(202);
        String second = mailbox.await(email).token("reset");

        client().post("/api/auth/password/reset", ApiClient.json("token", first, "password", NEW)).expectStatus(400);
        jdbc.sql("UPDATE one_time_tokens SET expires_at = now() - interval '1 second' WHERE purpose = 'RESET_PASSWORD'").update();
        client().post("/api/auth/password/reset", ApiClient.json("token", second, "password", NEW)).expectStatus(400);
    }

    @Test
    void changePasswordNeedsCurrentPasswordAndEndsOtherSessions() throws Exception {
        String email = uniqueEmail("changer");
        createAccount(email, OLD);
        ApiClient phone = loggedIn(email, OLD);
        ApiClient laptop = loggedIn(email, OLD);

        Response wrong = laptop.post("/api/me/password", "{\"currentPassword\":\"nope nope nope\",\"newPassword\":\"" + NEW + "\"}").expectStatus(400);
        assertThat(wrong.code()).isEqualTo("wrong-password");

        String before = laptop.cookie(SESSION_COOKIE);
        laptop.post("/api/me/password", "{\"currentPassword\":\"" + OLD + "\",\"newPassword\":\"" + NEW + "\"}").expectStatus(204);
        assertThat(laptop.cookie(SESSION_COOKIE)).as("session id rotated").isNotEqualTo(before);
        laptop.get("/api/me").expectStatus(200);
        phone.get("/api/me").expectStatus(401);
        assertThat(mailbox.await(email).subject()).contains("password was changed");
    }

    @Test
    void exportContainsMyAccountAndDesigns() throws Exception {
        String email = uniqueEmail("exporter");
        createAccount(email, OLD);
        ApiClient c = loggedIn(email, OLD);
        c.put("/api/designs/custom", "{\"data\":{\"nodes\":[{\"site\":\"fra\"}]}}").expectStatus(200);
        Response export = c.get("/api/me/export").expectStatus(200);
        assertThat(export.raw().getHeader("Content-Disposition")).contains("attachment");
        assertThat(export.json().path("account").path("email").asString()).isEqualTo(email);
        assertThat(export.json().path("designs").get(0).path("data").path("nodes").get(0).path("site").asString()).isEqualTo("fra");
        assertThat(export.body()).doesNotContain("argon2");
    }

    @Test
    void deleteAccountRemovesEverything() throws Exception {
        String email = uniqueEmail("leaver");
        createAccount(email, OLD);
        ApiClient c = loggedIn(email, OLD);
        ApiClient other = loggedIn(email, OLD);
        c.put("/api/designs/custom", "{\"data\":{\"nodes\":[]}}").expectStatus(200);

        c.delete("/api/me", "{\"password\":\"wrong password here\"}").expectStatus(400);
        c.delete("/api/me", "{\"password\":\"" + OLD + "\"}").expectStatus(204);

        c.get("/api/me").expectStatus(401);
        other.get("/api/me").expectStatus(401);
        client().post("/api/auth/login", ApiClient.json("email", email, "password", OLD)).expectStatus(401);
        assertThat(jdbc.sql("SELECT count(*) FROM users WHERE email = :e").param("e", email).query(Long.class).single()).isZero();
    }

    @Test
    void currentPasswordChecksAreRateLimited() throws Exception {
        String email = uniqueEmail("prober");
        createAccount(email, OLD);
        ApiClient c = loggedIn(email, OLD);
        for (int i = 0; i < 5; i++) c.delete("/api/me", "{\"password\":\"guess " + i + " guess\"}").expectStatus(400);
        c.delete("/api/me", "{\"password\":\"" + OLD + "\"}").expectStatus(429);
    }
}
