package de.gxp.modulehost.control;

import java.util.Set;

import de.gxp.modulehost.entity.ModuleContent;
import io.quarkus.hibernate.orm.panache.PanacheRepositoryBase;
import jakarta.enterprise.context.ApplicationScoped;

/** Data access for {@code module_content} and {@code module_image}. */
@ApplicationScoped
class ModuleContentRepository implements PanacheRepositoryBase<ModuleContent, String> {

    void upsert(String menuItemKey, int schemaVersion, String json) {
        getEntityManager()
                .createNativeQuery("insert into module_content (menu_item_key, schema_version, content)"
                        + " values (:key, :version, cast(:content as jsonb))"
                        + " on conflict (menu_item_key) do update set"
                        + " schema_version = excluded.schema_version, content = excluded.content")
                .setParameter("key", menuItemKey)
                .setParameter("version", schemaVersion)
                .setParameter("content", json)
                .executeUpdate();
    }

    /** After {@link #upsert}, whose row these belong to. */
    void replaceImages(String menuItemKey, Set<Long> assetIds) {
        getEntityManager().createNativeQuery("delete from module_image where menu_item_key = :key")
                .setParameter("key", menuItemKey)
                .executeUpdate();
        getEntityManager()
                .createNativeQuery("insert into module_image (menu_item_key, asset_id)"
                        + " select :key, unnest(cast(:ids as bigint[]))")
                .setParameter("key", menuItemKey)
                .setParameter("ids", assetIds.toArray(Long[]::new))
                .executeUpdate();
    }
}
