package dev.netsim.api.user;

import java.time.Instant;
import java.util.UUID;

/** A row of the {@code users} table. {@code passwordHash} is an Argon2id hash, never a password. */
public record User(UUID id, String email, String passwordHash, Instant createdAt) {

    @Override
    public String toString() { // keep the hash and email out of logs and debugger output
        return "User[id=" + id + "]";
    }
}
