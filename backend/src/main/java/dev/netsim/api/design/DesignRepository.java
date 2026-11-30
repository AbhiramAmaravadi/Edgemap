package dev.netsim.api.design;

import java.sql.ResultSet;
import java.sql.SQLException;
import java.time.Instant;
import java.time.OffsetDateTime;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Repository;

import com.fasterxml.jackson.annotation.JsonRawValue;

/**
 * Saved designs. <b>Every statement filters on owner_id</b>, which always comes from the session,
 * never from the request. There is no method that loads a design by slot alone, so code in this
 * project has no way to read another user's design (no IDOR).
 */
@Repository
public class DesignRepository {

    /** {@code data} is JSON straight from Postgres' jsonb column, so it is emitted as-is. */
    public record Design(String slot, @JsonRawValue String data, Instant updatedAt) {}

    private final JdbcClient jdbc;

    public DesignRepository(JdbcClient jdbc) {
        this.jdbc = jdbc;
    }

    public List<Design> list(UUID owner) {
        return jdbc.sql("SELECT slot, data::text AS data, updated_at FROM designs WHERE owner_id = :owner ORDER BY slot")
                .param("owner", owner)
                .query(DesignRepository::map)
                .list();
    }

    public Optional<Design> find(UUID owner, String slot) {
        return jdbc.sql("SELECT slot, data::text AS data, updated_at FROM designs WHERE owner_id = :owner AND slot = :slot")
                .param("owner", owner)
                .param("slot", slot)
                .query(DesignRepository::map)
                .optional();
    }

    public boolean exists(UUID owner, String slot) {
        return find(owner, slot).isPresent();
    }

    public int count(UUID owner) {
        return jdbc.sql("SELECT count(*) FROM designs WHERE owner_id = :owner").param("owner", owner).query(Integer.class).single();
    }

    public Design upsert(UUID owner, String slot, String json) {
        return jdbc.sql("""
                INSERT INTO designs (owner_id, slot, data) VALUES (:owner, :slot, CAST(:data AS jsonb))
                ON CONFLICT (owner_id, slot) DO UPDATE SET data = EXCLUDED.data, updated_at = now()
                RETURNING slot, data::text AS data, updated_at""")
                .param("owner", owner)
                .param("slot", slot)
                .param("data", json)
                .query(DesignRepository::map)
                .single();
    }

    public boolean delete(UUID owner, String slot) {
        return jdbc.sql("DELETE FROM designs WHERE owner_id = :owner AND slot = :slot")
                .param("owner", owner)
                .param("slot", slot)
                .update() > 0;
    }

    private static Design map(ResultSet rs, int row) throws SQLException {
        return new Design(rs.getString("slot"), rs.getString("data"), rs.getObject("updated_at", OffsetDateTime.class).toInstant());
    }
}
