package de.gxp.asset.control;

import java.util.Collection;
import java.util.List;
import java.util.Map;
import java.util.stream.Collectors;

import de.gxp.api.model.AssetUsePlace;
import de.gxp.asset.entity.Asset;
import de.gxp.asset.entity.AssetMetaRow;
import io.quarkus.hibernate.orm.panache.PanacheRepository;
import jakarta.enterprise.context.ApplicationScoped;

/**
 * Control (data access) — package-private, reachable only through
 * {@link AssetControl}. It lives in {@code .control} rather than beside the
 * entity precisely so it can stay package-private (spec §4).
 */
@ApplicationScoped
class AssetRepository implements PanacheRepository<Asset> {

    /** Metadata only — neither the image nor its thumbnail is selected. */
    List<AssetMetaRow> listMetadata() {
        return getEntityManager().createQuery(
                "select new de.gxp.asset.entity.AssetMetaRow(a.id, a.mimeType, a.byteSize, a.width, a.height, a.sha256,"
                        + " a.kind, a.name, a.uploadedAt) from Asset a order by a.id desc",
                AssetMetaRow.class).getResultList();
    }

    /** Without reading the image itself; {@code null} when there is no such asset. */
    Thumbnail thumbnailOf(long assetId) {
        return getEntityManager()
                .createQuery("select new de.gxp.asset.control.AssetRepository$Thumbnail(a.thumbnail, a.mimeType, a.sha256)"
                        + " from Asset a where a.id = :id", Thumbnail.class)
                .setParameter("id", assetId).getResultStream().findFirst().orElse(null);
    }

    /** @param sha256 of the image it belongs to */
    record Thumbnail(byte[] bytes, String mimeType, String sha256) {
    }

    /** The stored image alone; {@code null} when there is no such asset. */
    byte[] dataOf(long assetId) {
        return getEntityManager().createQuery("select a.data from Asset a where a.id = :id", byte[].class)
                .setParameter("id", assetId).getResultStream().findFirst().orElse(null);
    }

    /** Writes nothing else of the asset: with it the image would go back to the database as well. */
    void keepThumbnail(long assetId, byte[] thumbnail) {
        update("thumbnail = ?1 where id = ?2", thumbnail, assetId);
    }

    /** The kinds of those of the assets that exist. */
    Map<Long, String> kindsOf(Collection<Long> assetIds) {
        return getEntityManager()
                .createQuery("select a.id, a.kind from Asset a where a.id in :ids", Object[].class)
                .setParameter("ids", assetIds).getResultStream()
                .collect(Collectors.toMap(row -> (Long) row[0], row -> (String) row[1]));
    }

    /**
     * Where images are used. Deliberately a native query on the referencing TABLES: the
     * property/room/module entities belong to their own packages and never leave them;
     * injecting those Controls here would make the dependency circular (they already inject
     * {@link AssetControl} for kind checks). The FKs are ON DELETE RESTRICT as the
     * database-level backstop.
     *
     * @param assetId of one image, or {@code null} for all
     */
    @SuppressWarnings("unchecked")
    List<AssetUse> uses(Long assetId) {
        List<Object[]> rows = getEntityManager().createNativeQuery("""
                select * from (
                    select logo_asset_id as asset_id, 'PROPERTY_LOGO' as place, 'property (logo)' as reference,
                           cast(null as bigint) as room_id, cast(null as text) as room_name, cast(null as text) as module
                    from property
                    union all
                    select artwork_asset_id, 'PROPERTY_ARTWORK', 'property (artwork)', null, null, null from property
                    union all
                    select artwork_asset_id, 'ROOM_ARTWORK', 'room ' || code || ' (artwork)', id, display_name, null
                    from room
                    union all
                    select asset_id, 'MODULE', 'module ' || menu_item_key, null, null, menu_item_key from module_image
                ) used
                where asset_id = coalesce(cast(:id as bigint), asset_id)
                order by asset_id, reference
                """).setParameter("id", assetId).getResultList();
        Map<String, Map<String, String>> labels = rows.stream().anyMatch(row -> row[5] != null)
                ? sectionLabels() : Map.of();
        return rows.stream().map(row -> new AssetUse(((Number) row[0]).longValue(),
                AssetUsePlace.fromValue((String) row[1]), (String) row[2],
                row[3] == null ? null : ((Number) row[3]).longValue(), (String) row[4],
                (String) row[5], row[5] == null ? null : labels.getOrDefault(row[5], Map.of()))).toList();
    }

    /** What the sections of the modules are called as shipped, by key and language. */
    @SuppressWarnings("unchecked")
    private Map<String, Map<String, String>> sectionLabels() {
        List<Object[]> rows = getEntityManager().createNativeQuery(
                "select key, language, label from menu_item_definition_translation").getResultList();
        return rows.stream().collect(Collectors.groupingBy(row -> (String) row[0],
                Collectors.toMap(row -> (String) row[1], row -> (String) row[2])));
    }
}
