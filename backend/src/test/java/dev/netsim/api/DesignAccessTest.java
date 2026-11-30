package dev.netsim.api;

import static org.assertj.core.api.Assertions.assertThat;

import org.junit.jupiter.api.Test;

import dev.netsim.api.support.ApiClient;
import dev.netsim.api.support.ApiClient.Response;
import dev.netsim.api.support.IntegrationTest;

/** Saved designs: only their owner can read, change or delete them, and input is bounded. */
class DesignAccessTest extends IntegrationTest {

    static final String PASSWORD = "saffron glacier ripple oak";

    @Test
    void ownerCanSaveListLoadAndDelete() throws Exception {
        ApiClient alice = newUser("alice");
        alice.put("/api/designs/streamflix", "{\"data\":{\"nodes\":[{\"site\":\"iad\",\"kind\":\"region\"}]}}").expectStatus(200);
        alice.put("/api/designs/streamflix", "{\"data\":{\"nodes\":[{\"site\":\"fra\",\"kind\":\"region\"}]}}").expectStatus(200);

        Response list = alice.get("/api/designs").expectStatus(200);
        assertThat(list.json()).hasSize(1);
        assertThat(alice.get("/api/designs/streamflix").expectStatus(200).json().path("data").path("nodes").get(0).path("site").asString()).isEqualTo("fra");

        alice.delete("/api/designs/streamflix", null).expectStatus(204);
        alice.get("/api/designs/streamflix").expectStatus(404);
    }

    @Test
    void userBCannotReadChangeOrDeleteUserAsDesigns() throws Exception {
        ApiClient alice = newUser("alice");
        ApiClient bob = newUser("bob");
        alice.put("/api/designs/custom", "{\"data\":{\"secret\":\"alice-only\"}}").expectStatus(200);

        assertThat(bob.get("/api/designs").expectStatus(200).body()).doesNotContain("alice-only");
        bob.get("/api/designs/custom").expectStatus(404);
        bob.delete("/api/designs/custom", null).expectStatus(404);
        bob.put("/api/designs/custom", "{\"data\":{\"secret\":\"bob-was-here\"}}").expectStatus(200); // creates Bob's own

        assertThat(alice.get("/api/designs/custom").expectStatus(200).json().path("data").path("secret").asString()).isEqualTo("alice-only");
        assertThat(bob.get("/api/designs/custom").expectStatus(200).json().path("data").path("secret").asString()).isEqualTo("bob-was-here");
    }

    @Test
    void ownerCannotBeChosenByTheClient() throws Exception {
        ApiClient alice = newUser("alice");
        ApiClient bob = newUser("bob");
        alice.put("/api/designs/custom", "{\"data\":{\"v\":1}}").expectStatus(200);
        String aliceId = jdbc.sql("SELECT owner_id::text FROM designs WHERE data->>'v' = '1' LIMIT 1").query(String.class).single();
        // Extra fields such as owner_id are ignored; the owner always comes from the session.
        bob.put("/api/designs/custom", "{\"owner_id\":\"" + aliceId + "\",\"ownerId\":\"" + aliceId + "\",\"data\":{\"v\":2}}").expectStatus(200);
        assertThat(alice.get("/api/designs/custom").json().path("data").path("v").asInt()).isEqualTo(1);
    }

    @Test
    void anonymousUsersCannotTouchDesigns() throws Exception {
        ApiClient anon = client();
        anon.get("/api/designs").expectStatus(401);
        anon.put("/api/designs/custom", "{\"data\":{}}").expectStatus(401);
        anon.get("/api/me").expectStatus(401);
    }

    @Test
    void designInputIsValidatedAndBounded() throws Exception {
        ApiClient c = newUser("validator");
        assertThat(c.put("/api/designs/custom", "{\"data\":[1,2,3]}").expectStatus(400).code()).isEqualTo("invalid-design");
        assertThat(c.put("/api/designs/custom", "{\"data\":null}").expectStatus(400).code()).isEqualTo("invalid-design");
        assertThat(c.put("/api/designs/Bad_Slot!", "{\"data\":{}}").expectStatus(400).code()).isEqualTo("invalid-slot");
        assertThat(c.put("/api/designs/custom", "{\"data\":{").expectStatus(400).code()).isEqualTo("invalid-json");

        String big = "{\"data\":{\"blob\":\"" + "x".repeat(70_000) + "\"}}"; // over the 64 KB design limit
        c.put("/api/designs/custom", big).expectStatus(413);
        String huge = "{\"data\":{\"blob\":\"" + "x".repeat(200_000) + "\"}}"; // over the 128 KB request limit
        c.put("/api/designs/custom", huge).expectStatus(413);
    }

    @Test
    void numberOfDesignsPerUserIsCapped() throws Exception {
        ApiClient c = newUser("hoarder");
        for (int i = 0; i < 50; i++) c.put("/api/designs/d" + i, "{\"data\":{}}").expectStatus(200);
        assertThat(c.put("/api/designs/one-too-many", "{\"data\":{}}").expectStatus(409).code()).isEqualTo("too-many");
        c.put("/api/designs/d7", "{\"data\":{\"updated\":true}}").expectStatus(200); // updating existing is fine
    }

    private ApiClient newUser(String name) throws Exception {
        String email = uniqueEmail(name);
        createAccount(email, PASSWORD);
        return loggedIn(email, PASSWORD);
    }
}
