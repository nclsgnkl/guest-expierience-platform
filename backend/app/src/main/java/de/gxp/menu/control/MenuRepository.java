package de.gxp.menu.control;

import java.util.List;

import de.gxp.menu.entity.ActionCardConfig;
import de.gxp.menu.entity.MenuItemConfig;
import de.gxp.menu.entity.MenuItemConfigTranslation;
import de.gxp.menu.entity.MenuItemDefinition;
import de.gxp.menu.entity.MenuItemDefinitionTranslation;
import de.gxp.menu.entity.RoomShowsNone;
import de.gxp.menu.entity.WidgetConfig;
import io.quarkus.hibernate.orm.panache.PanacheRepositoryBase;
import jakarta.enterprise.context.ApplicationScoped;

/**
 * Control (data access) — package-private data access for the menu
 * consistency unit: catalogue, config rows, action cards and widgets live in ONE
 * feature because invariants 2/3 make them one transactional unit (design
 * decision). It lives in {@code .control} rather than beside the entities
 * precisely so it can stay package-private (spec §4).
 */
@ApplicationScoped
class MenuRepository implements PanacheRepositoryBase<MenuItemDefinition, String> {

    List<MenuItemDefinition> catalogue() {
        return list("order by defaultSortIndex");
    }

    List<MenuItemDefinitionTranslation> definitionTranslations() {
        return getEntityManager()
                .createQuery("select t from MenuItemDefinitionTranslation t order by t.key, t.language",
                        MenuItemDefinitionTranslation.class)
                .getResultList();
    }

    List<MenuItemConfig> configsOf(Long roomId) {
        String scope = roomId == null ? "c.roomId is null" : "c.roomId = :roomId";
        var query = getEntityManager().createQuery(
                "select c from MenuItemConfig c where " + scope + " order by c.menuItemKey", MenuItemConfig.class);
        if (roomId != null) {
            query.setParameter("roomId", roomId);
        }
        return query.getResultList();
    }

    List<MenuItemConfigTranslation> configTranslationsOf(List<Long> configIds) {
        if (configIds.isEmpty()) {
            return List.of();
        }
        return getEntityManager()
                .createQuery("select t from MenuItemConfigTranslation t where t.configId in :ids order by t.language",
                        MenuItemConfigTranslation.class)
                .setParameter("ids", configIds).getResultList();
    }

    /** Explicit room-level "enabled" overrides of one item (ceiling rule 3). */
    List<MenuItemConfig> roomEnableRowsOf(String menuItemKey) {
        return getEntityManager().createQuery(
                "select c from MenuItemConfig c where c.menuItemKey = :key"
                        + " and c.roomId is not null and c.enabled = true order by c.roomId",
                MenuItemConfig.class)
                .setParameter("key", menuItemKey).getResultList();
    }

    /** Bulk delete executes immediately; the DB cascades the translations. */
    void deleteConfigsOf(Long roomId) {
        var em = getEntityManager();
        if (roomId == null) {
            em.createQuery("delete from MenuItemConfig c where c.roomId is null").executeUpdate();
        } else {
            em.createQuery("delete from MenuItemConfig c where c.roomId = :roomId")
                    .setParameter("roomId", roomId).executeUpdate();
        }
    }

    void persistConfig(MenuItemConfig config, List<MenuItemConfigTranslation> translations) {
        var em = getEntityManager();
        em.persist(config);
        em.flush(); // the generated id keys the translations
        for (MenuItemConfigTranslation translation : translations) {
            translation.configId = config.id;
            em.persist(translation);
        }
    }

    List<ActionCardConfig> cardsOf(Long roomId) {
        String scope = roomId == null ? "c.roomId is null" : "c.roomId = :roomId";
        var query = getEntityManager().createQuery(
                "select c from ActionCardConfig c where " + scope + " order by c.sortIndex", ActionCardConfig.class);
        if (roomId != null) {
            query.setParameter("roomId", roomId);
        }
        return query.getResultList();
    }

    /** Of every scope, the property's first. */
    List<ActionCardConfig> allCards() {
        return getEntityManager().createQuery(
                "select c from ActionCardConfig c order by c.roomId nulls first, c.sortIndex", ActionCardConfig.class)
                .getResultList();
    }

    void deleteCardsOf(Long roomId) {
        var em = getEntityManager();
        if (roomId == null) {
            em.createQuery("delete from ActionCardConfig c where c.roomId is null").executeUpdate();
        } else {
            em.createQuery("delete from ActionCardConfig c where c.roomId = :roomId")
                    .setParameter("roomId", roomId).executeUpdate();
        }
    }

    void persistCard(ActionCardConfig card) {
        getEntityManager().persist(card);
    }

    List<WidgetConfig> widgetsOf(Long roomId) {
        String scope = roomId == null ? "w.roomId is null" : "w.roomId = :roomId";
        var query = getEntityManager().createQuery(
                "select w from WidgetConfig w where " + scope + " order by w.sortIndex", WidgetConfig.class);
        if (roomId != null) {
            query.setParameter("roomId", roomId);
        }
        return query.getResultList();
    }

    /** Of every scope, the property's first. */
    List<WidgetConfig> allWidgets() {
        return getEntityManager().createQuery(
                "select w from WidgetConfig w order by w.roomId nulls first, w.sortIndex", WidgetConfig.class)
                .getResultList();
    }

    void deleteWidgetsOf(Long roomId) {
        var em = getEntityManager();
        if (roomId == null) {
            em.createQuery("delete from WidgetConfig w where w.roomId is null").executeUpdate();
        } else {
            em.createQuery("delete from WidgetConfig w where w.roomId = :roomId")
                    .setParameter("roomId", roomId).executeUpdate();
        }
    }

    void persistWidget(WidgetConfig widget) {
        getEntityManager().persist(widget);
    }

    boolean showsNone(Long roomId, String kind) {
        return getEntityManager().createQuery(
                "select count(n) from RoomShowsNone n where n.roomId = :roomId and n.kind = :kind", Long.class)
                .setParameter("roomId", roomId).setParameter("kind", kind).getSingleResult() > 0;
    }

    void setShowsNone(Long roomId, String kind, boolean none) {
        var em = getEntityManager();
        em.createQuery("delete from RoomShowsNone n where n.roomId = :roomId and n.kind = :kind")
                .setParameter("roomId", roomId).setParameter("kind", kind).executeUpdate();
        if (none) {
            em.persist(new RoomShowsNone(roomId, kind));
        }
    }
}
