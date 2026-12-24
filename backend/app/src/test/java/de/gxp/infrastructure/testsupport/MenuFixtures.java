package de.gxp.infrastructure.testsupport;

import io.quarkus.narayana.jta.QuarkusTransaction;
import jakarta.persistence.EntityManager;

/**
 * Test-only menu state repair, the {@link DeviceFixtures} precedent: native
 * SQL that arranges database state a test needs, rather than driving it
 * through the manager API.
 *
 * <p>{@code PUT /api/manager/menu-config} is a WHOLE-SET REPLACE, so a test
 * that replaces or clears the property-scope config also deletes the
 * {@code enabled = false} rows the migrations write for {@code wlan},
 * {@code transit} and {@code weather}. Absence of a config row resolves to *enabled*, so without a
 * repair the menu-size assertions of whatever class runs next in the shared
 * database would depend on test order.
 */
public final class MenuFixtures {

    private MenuFixtures() {
    }

    /**
     * Restores the property-scope opt-out rows. {@code ON CONFLICT DO NOTHING}
     * against {@code uq_menu_item_config_scope}, so a row a test deliberately
     * left in place is never rewritten.
     */
    public static void restoreCatalogueOptOut(EntityManager entityManager) {
        QuarkusTransaction.requiringNew().run(() -> entityManager.createNativeQuery(
                "insert into menu_item_config (menu_item_key, room_id, enabled)"
                        + " values ('wlan', null, false), ('transit', null, false), ('weather', null, false)"
                        + " on conflict (menu_item_key, room_id) do nothing")
                .executeUpdate());
    }

    /** Switches the {@code wlan} section on, which ships disabled. */
    public static void enableWlan(EntityManager entityManager) {
        enable(entityManager, "wlan");
    }

    /** Switches the {@code transit} section on, which ships disabled. */
    public static void enableTransit(EntityManager entityManager) {
        enable(entityManager, "transit");
    }

    /** Switches the {@code weather} section on, which ships disabled. */
    public static void enableWeather(EntityManager entityManager) {
        enable(entityManager, "weather");
    }

    private static void enable(EntityManager entityManager, String key) {
        QuarkusTransaction.requiringNew().run(() -> entityManager.createNativeQuery(
                "insert into menu_item_config (menu_item_key, room_id, enabled) values (:key, null, true)"
                        + " on conflict (menu_item_key, room_id) do update set enabled = true")
                .setParameter("key", key)
                .executeUpdate());
    }

    /** The property's menu configuration as the migrations leave it. */
    public static void resetPropertyConfig(EntityManager entityManager) {
        QuarkusTransaction.requiringNew().run(() -> entityManager.createNativeQuery(
                "delete from menu_item_config where room_id is null").executeUpdate());
        restoreCatalogueOptOut(entityManager);
    }
}
