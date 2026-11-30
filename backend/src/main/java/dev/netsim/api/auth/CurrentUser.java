package dev.netsim.api.auth;

import java.io.Serial;
import java.io.Serializable;
import java.util.UUID;

import org.springframework.security.core.AuthenticatedPrincipal;

/**
 * The logged-in user, as stored in the server-side session. {@link #getName()} returns the user id,
 * which Spring Session indexes so we can end every session of one user at once.
 */
public record CurrentUser(UUID id, String email) implements AuthenticatedPrincipal, Serializable {

    @Serial
    private static final long serialVersionUID = 1L;

    @Override
    public String getName() {
        return id.toString();
    }
}
