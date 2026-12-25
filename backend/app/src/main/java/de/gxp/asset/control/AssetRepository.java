package de.gxp.asset.control;

import java.util.Collection;
import java.util.List;
import java.util.Map;
import java.util.stream.Collectors;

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

    /** Metadata only — the payload column is deliberately never selected. */
    List<AssetMetaRow> listMetadata() {
        return getEntityManager().createQuery(
                "select new de.gxp.asset.entity.AssetMetaRow(a.id, a.mimeType, a.byteSize, a.width, a.height, a.sha256, a.kind) "
                        + "from Asset a order by a.id",
                AssetMetaRow.class).getResultList();
    }

    /** The kinds of those of the assets that exist. */
    Map<Long, String> kindsOf(Collection<Long> assetIds) {
        return getEntityManager()
                .createQuery("select a.id, a.kind from Asset a where a.id in :ids", Object[].class)
                .setParameter("ids", assetIds).getResultStream()
                .collect(Collectors.toMap(row -> (Long) row[0], row -> (String) row[1]));
    }

    /**
     * Who references this asset (delete guard, REQ-324)? Deliberately a
     * native query on the referencing TABLES: the property/room/module entities
     * belong to their own packages and never leave them; injecting those
     * Controls here would make the dependency circular (they already inject
     * {@link AssetControl} for kind checks). The FKs are ON DELETE RESTRICT
     * as the database-level backstop.
     */
    @SuppressWarnings("unchecked")
    List<String> findReferrers(long assetId) {
        return getEntityManager().createNativeQuery("""
                select 'property (logo)' as referrer from property where logo_asset_id = :id
                union all
                select 'property (artwork)' from property where artwork_asset_id = :id
                union all
                select 'room ' || code || ' (artwork)' from room where artwork_asset_id = :id
                union all
                select 'module ' || menu_item_key from module_image where asset_id = :id
                order by referrer
                """).setParameter("id", assetId).getResultList();
    }
}
