package dev.netsim.api.design;

import java.nio.charset.StandardCharsets;
import java.util.List;
import java.util.regex.Pattern;

import jakarta.validation.Valid;
import jakarta.validation.constraints.NotNull;

import org.springframework.http.HttpStatus;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

import dev.netsim.api.auth.CurrentUser;
import dev.netsim.api.config.NetsimProperties;
import dev.netsim.api.design.DesignRepository.Design;
import dev.netsim.api.web.ApiException;
import tools.jackson.databind.JsonNode;

/**
 * The logged-in user's saved designs, one per slot ("custom" for free play, or a challenge id).
 * The owner is always taken from the session ({@code @AuthenticationPrincipal}), never from the URL
 * or body.
 */
@RestController
@RequestMapping("/api/designs")
public class DesignController {

    private static final Pattern SLOT = Pattern.compile("[a-z0-9-]{1,40}");

    private final DesignRepository designs;
    private final int maxBytes;
    private final int maxCount;

    public DesignController(DesignRepository designs, NetsimProperties props) {
        this.designs = designs;
        this.maxBytes = props.designs().maxBytes();
        this.maxCount = props.designs().maxCount();
    }

    public record SaveRequest(@NotNull(message = "data is required") JsonNode data) {}

    @GetMapping
    List<Design> list(@AuthenticationPrincipal CurrentUser me) {
        return designs.list(me.id());
    }

    @GetMapping("/{slot}")
    Design get(@AuthenticationPrincipal CurrentUser me, @PathVariable String slot) {
        return designs.find(me.id(), checkSlot(slot)).orElseThrow(ApiException::notFound);
    }

    @PutMapping("/{slot}")
    Design save(@AuthenticationPrincipal CurrentUser me, @PathVariable String slot, @Valid @RequestBody SaveRequest body) {
        checkSlot(slot);
        if (!body.data().isObject()) throw ApiException.badRequest("invalid-design", "A design must be a JSON object.");
        String json = body.data().toString();
        if (json.getBytes(StandardCharsets.UTF_8).length > maxBytes) {
            throw new ApiException(HttpStatus.CONTENT_TOO_LARGE, "too-large", "This design is too large to save.");
        }
        if (!designs.exists(me.id(), slot) && designs.count(me.id()) >= maxCount) {
            throw new ApiException(HttpStatus.CONFLICT, "too-many", "You've reached the limit of " + maxCount + " saved designs.");
        }
        return designs.upsert(me.id(), slot, json);
    }

    @DeleteMapping("/{slot}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    void delete(@AuthenticationPrincipal CurrentUser me, @PathVariable String slot) {
        if (!designs.delete(me.id(), checkSlot(slot))) throw ApiException.notFound();
    }

    private static String checkSlot(String slot) {
        if (slot == null || !SLOT.matcher(slot).matches()) throw ApiException.badRequest("invalid-slot", "Invalid design name.");
        return slot;
    }
}
