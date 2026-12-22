package de.gxp.modulehost.control;

import de.gxp.modulehost.entity.ModuleContent;
import io.quarkus.hibernate.orm.panache.PanacheRepositoryBase;
import jakarta.enterprise.context.ApplicationScoped;

/** Data access for {@code module_content}. */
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
}
