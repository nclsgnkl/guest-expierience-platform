package de.gxp.modulehost.entity;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.Table;

/**
 * One module's stored content. Read only as an entity: the {@code jsonb} column
 * is written natively by the repository.
 */
@Entity
@Table(name = "module_content")
public class ModuleContent {

    @Id
    @Column(name = "menu_item_key")
    public String menuItemKey;

    @Column(name = "schema_version", nullable = false)
    public int schemaVersion;

    // the type is named so that the dev-mode schema validation does not expect varchar
    @Column(nullable = false, columnDefinition = "jsonb")
    public String content;
}
