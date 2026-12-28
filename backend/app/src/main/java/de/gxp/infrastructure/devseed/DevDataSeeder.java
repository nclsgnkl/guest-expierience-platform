package de.gxp.infrastructure.devseed;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.HexFormat;
import java.util.List;
import java.util.Map;

import io.quarkus.arc.profile.IfBuildProfile;
import io.quarkus.runtime.StartupEvent;
import jakarta.enterprise.context.ApplicationScoped;
import jakarta.enterprise.event.Observes;
import jakarta.persistence.EntityManager;
import jakarta.transaction.Transactional;

/**
 * {@code %dev}-only convenience seed: a fresh
 * {@code quarkus:dev} database gets one paired device, an active stay and the
 * example-property content, so the Angular dev server renders a fully paired,
 * occupied kiosk with zero manual pairing.
 *
 * <p><b>{@code %prod} inertness is build-time</b>:
 * {@code @IfBuildProfile("dev")} removes this bean from the container at
 * augmentation — it does not exist in the {@code %prod} or {@code %test}
 * artifact. The dev token literal below is deliberately public knowledge
 * (documented in {@code backend/README.md}); its safety derives from its hash
 * never existing in a production database, never from secrecy.
 *
 * <p>Seeding is plain SQL against the migrated schema (the
 * {@code de.gxp.infrastructure.testsupport.DeviceFixtures} precedent): the packages' write
 * paths are admin-role Controls that a startup observer has no identity to
 * call, and their invariants are re-enforced here by the same DB constraints
 * the migrations installed (hex-shape checks, sort-index bounds, scope
 * uniqueness). SHA-256-hex is the identical algorithm the device and auth
 * features use internally; both of those helpers are package-private inside
 * their own {@code control} package and are deliberately NOT named here —
 * naming them would be exactly the cross-feature reach the architecture
 * guards forbid — hence the local three-line JDK call (same reasoning as
 * {@code DeviceFixtures}).
 *
 * <p>Idempotent: when the dev device row already exists (a live-reload
 * restart against the same Dev Services database) the whole seed is a no-op,
 * so nothing a developer edited via the manager API is ever overwritten.
 */
@ApplicationScoped
@IfBuildProfile("dev")
public class DevDataSeeder {

    /** Public, dev-only — see the class comment and backend/README.md. */
    public static final String DEV_DEVICE_TOKEN = "gxp-dev-device-token";

    private static final Map<String, Map<String, String>> PROPERTY_TRANSLATIONS = Map.of(
            "de", Map.of(
                    "hero_subtitle", "Schön, dass ihr da seid",
                    "headline", "Willkommen im Airbnb von {stay.displayName}!",
                    "paragraph", "Entspannt euch, genießt die Zeit und fühlt euch wie zuhause.",
                    "standby_headline", "{property.name}",
                    "standby_message", "Herzlich willkommen"),
            "en", Map.of(
                    "hero_subtitle", "Great to have you here",
                    "headline", "Welcome to {stay.displayName}'s Airbnb!",
                    "paragraph", "Relax, enjoy your stay and make yourself at home.",
                    "standby_headline", "{property.name}",
                    "standby_message", "Welcome"));

    private record Card(String module, String card) {
    }

    private static final List<Card> CARDS = List.of(
            new Card("wlan", "guest-wifi"),
            new Card("info", "check-out"));

    /**
     * Raw templates; the English check-out carries no "Uhr" on purpose.
     */
    private static final String INFO_CONTENT = """
            {"topics": [
              {"id": "check-out",
               "title": {"de": "Anreise & Abreise", "en": "Arrival & departure"},
               "lede": {"de": "So kommt ihr rein, und so hinterlasst ihr die Wohnung.",
                        "en": "How to get in, and how to leave the flat."},
               "rows": [
                 {"label": {"de": "Check-out", "en": "Check-out"}, "style": "FACT",
                  "value": {"de": "{stay.checkOut|date}, {stay.checkOut|time} Uhr",
                            "en": "{stay.checkOut|date}, {stay.checkOut|time}"}},
                 {"label": {"de": "Schlüssel", "en": "Keys"}, "style": "TEXT",
                  "value": {"de": "Legt ihn bitte auf den Küchentisch und zieht die Tür zu.",
                            "en": "Please leave them on the kitchen table and pull the door shut."}},
                 {"label": {"de": "Vor dem Gehen", "en": "Before you leave"}, "style": "TEXT",
                  "value": {"de": "Fenster schließen, Licht aus, Geschirr in die Spülmaschine.",
                            "en": "Close the windows, switch off the lights, put the dishes in the dishwasher."}},
                 {"label": {"de": "Check-in", "en": "Check-in"}, "style": "FACT",
                  "value": {"de": "Ab 15:00 Uhr", "en": "From 15:00"}},
                 {"label": {"de": "Schlüsselkasten", "en": "Key box"}, "style": "FACT",
                  "value": {"de": "2580", "en": "2580"}},
                 {"label": {"de": "Internet", "en": "Internet"}, "style": "TEXT",
                  "value": {"de": "Die Zugangsdaten stehen beim Gäste-WLAN.",
                            "en": "You will find the access data under guest Wi-Fi."}}
               ],
               "links": ["wlan", "transit", "weather"]},
              {"id": "hausordnung",
               "title": {"de": "Hausordnung", "en": "House rules"},
               "lede": {"de": "Damit sich alle im Haus wohlfühlen.",
                        "en": "So that everyone in the house feels at home."},
               "rows": [
                 {"label": {"de": "Nachtruhe", "en": "Quiet hours"}, "style": "FACT",
                  "value": {"de": "22 bis 7 Uhr", "en": "22:00 to 7:00"}},
                 {"label": {"de": "Rauchen", "en": "Smoking"}, "style": "TEXT",
                  "value": {"de": "Bitte nur draußen.", "en": "Outside only, please."}},
                 {"label": {"de": "Haustiere", "en": "Pets"}, "style": "TEXT",
                  "value": {"de": "Nach Absprache mit uns.", "en": "Please ask us first."}},
                 {"label": {"de": "Feiern", "en": "Parties"}, "style": "TEXT",
                  "value": {"de": "In der Wohnung bitte keine Partys.", "en": "No parties in the flat, please."}}
               ],
               "links": []},
              {"id": "parken",
               "title": {"de": "Parken", "en": "Parking"},
               "rows": [
                 {"label": {"de": "Stellplatz", "en": "Space"}, "style": "FACT",
                  "value": {"de": "Nr. 3", "en": "No. 3"}},
                 {"label": {"de": "Zufahrt", "en": "Access"}, "style": "TEXT",
                  "value": {"de": "Im Hof, die Einfahrt ist links neben dem Haus.",
                            "en": "In the yard, the entrance is to the left of the house."}}
               ],
               "links": ["transit", "surroundings"]},
              {"id": "muell",
               "title": {"de": "Müll & Recycling", "en": "Waste & recycling"},
               "lede": {"de": "Die Tonnen stehen im Hof hinter dem Fahrradschuppen.",
                        "en": "The bins are in the yard behind the bike shed."},
               "rows": [
                 {"label": {"de": "Restmüll", "en": "General waste"}, "style": "TEXT",
                  "value": {"de": "Graue Tonne", "en": "Grey bin"}},
                 {"label": {"de": "Papier", "en": "Paper"}, "style": "TEXT",
                  "value": {"de": "Blaue Tonne", "en": "Blue bin"}},
                 {"label": {"de": "Verpackungen", "en": "Packaging"}, "style": "TEXT",
                  "value": {"de": "Gelbe Tonne", "en": "Yellow bin"}}
               ],
               "links": []},
              {"id": "notfall",
               "title": {"de": "Notfall", "en": "Emergency"},
               "lede": {"de": "Bei Gefahr zuerst den Notruf wählen.",
                        "en": "In danger, call the emergency number first."},
               "rows": [
                 {"label": {"de": "Feuerwehr & Rettung", "en": "Fire & ambulance"}, "style": "FACT",
                  "value": {"de": "112", "en": "112"}},
                 {"label": {"de": "Polizei", "en": "Police"}, "style": "FACT",
                  "value": {"de": "110", "en": "110"}}
               ],
               "links": []}
            ]}
            """;

    /** An umlaut and a space in the network name, so the QR code gets them in dev. */
    private static final String WLAN_CONTENT = """
            {"ssid": "Gästehaus Meeresblick", "security": "WPA", "password": "Meeresrauschen-77",
             "hidden": false,
             "note": {"de": "Der Router steht im Flur.", "en": "The router is in the hallway."}}
            """;

    /**
     * Real stops as the stop search returns them, so that dev shows their real
     * departures.
     */
    private static final String TRANSIT_CONTENT = """
            {"region": "Regensburg",
             "stops": [
               {"name": "Pentling Ortsmitte", "lat": 48.983204, "lon": 12.058365},
               {"name": "Pentling Hölkeringer Straße", "lat": 48.980793, "lon": 12.062048},
               {"name": "Pentling Ahornstraße", "lat": 48.986683, "lon": 12.05832}
             ]}
            """;

    /** The station as the station search returns it, so that dev shows its real forecast. */
    private static final String WEATHER_CONTENT = """
            {"station": {"id": "10776", "name": "REGENSBURG", "lat": 49.0333, "lon": 12.1, "elevation": 365},
             "place": "Pentling"}
            """;

    /**
     * Invented places, so that dev shows a filled section without internet; the
     * position is a square in the town the weather is for. The box loads nothing by
     * itself: each new dev database would cost the map's source 130 MB.
     */
    private static final String SURROUNDINGS_CONTENT = """
            {"position": {"lat": 49.0188, "lon": 12.0935},
             "signature": {"de": "Familie Lindner", "en": "The Lindner family"},
             "adoptedPlaces": [], "automaticUpdates": false,
             "ownPlaces": [
               {"id": "own/00000000-0000-4000-8000-000000000001",
                "name": "Wirtshaus Siebenlöffel", "category": "restaurants",
                "lat": 49.0172, "lon": 12.0969,
                "address": "Musterweg 7, 93047 Regensburg", "phone": "+49 171 3920012",
                "extras": {"images": [], "recommended": true, "partner": true,
                  "note": {
                    "de": "Unser Stammlokal. Fragt nach dem Tisch im Innenhof und lasst Platz für den Apfelstrudel.",
                    "en": "Our local. Ask for the table in the courtyard and save room for the apple strudel."},
                  "benefit": {"offer": {"de": "10 % Rabatt auf Speisen", "en": "10% off all food"},
                              "redemption": {"de": "Zimmerkarte vor dem Bezahlen zeigen",
                                             "en": "Show your room card before paying"}}}},
               {"id": "own/00000000-0000-4000-8000-000000000002",
                "name": "Café Zimtschnute", "category": "cafes",
                "lat": 49.0201, "lon": 12.0913, "address": "Beispielgasse 3, 93047 Regensburg",
                "extras": {"images": [], "recommended": true, "partner": false,
                  "note": {"de": "Das beste Frühstück der Stadt. Am Wochenende lieber vor zehn Uhr kommen.",
                           "en": "The best breakfast in town. At weekends come before ten."}}},
               {"id": "own/00000000-0000-4000-8000-000000000003",
                "name": "Kaffeerösterei Bohnenfuchs", "category": "cafes",
                "lat": 49.0151, "lon": 12.1032,
                "extras": {"images": [], "recommended": false, "partner": true,
                  "link": "https://example.org/bohnenfuchs",
                  "benefit": {"offer": {"de": "Ein Espresso gratis", "en": "A free espresso"},
                              "redemption": {"de": "Beim Kauf einer Packung Bohnen, Zimmerkarte zeigen",
                                             "en": "When you buy a bag of beans, show your room card"}}}},
               {"id": "own/00000000-0000-4000-8000-000000000004",
                "name": "Brunnenhof mit den drei Fischen", "category": "sights",
                "lat": 49.0193, "lon": 12.0991,
                "extras": {"images": [], "recommended": false, "partner": false,
                  "note": {"de": "Leicht zu übersehen: Das Tor steht tagsüber offen.",
                           "en": "Easy to miss: the gate is open during the day."}}},
               {"id": "own/00000000-0000-4000-8000-000000000005",
                "name": "Bank mit Weitblick", "category": "nature",
                "lat": 49.0318, "lon": 12.0672,
                "extras": {"images": [], "recommended": true, "partner": false,
                  "note": {"de": "Hier geht die Sonne am schönsten unter.",
                           "en": "The best spot for the sunset."}}},
               {"id": "own/00000000-0000-4000-8000-000000000006",
                "name": "Hofladen Krautkorb", "category": "shopping",
                "lat": 48.9893, "lon": 12.1412, "address": "Am Beispielfeld 1, 93055 Regensburg",
                "extras": {"images": [], "recommended": false, "partner": false}},
               {"id": "own/00000000-0000-4000-8000-000000000007",
                "name": "Spielplatz Räuberinsel", "category": "family",
                "lat": 49.0236, "lon": 12.0858,
                "extras": {"images": [], "recommended": false, "partner": false}},
               {"id": "own/00000000-0000-4000-8000-000000000008",
                "name": "Berghütte Murmelruh", "category": "nature",
                "lat": 47.5605, "lon": 12.2874,
                "extras": {"images": [], "recommended": true, "partner": false,
                  "note": {"de": "Für einen ganzen Tag in den Bergen. Der Weg vom Parkplatz dauert etwa zwei Stunden.",
                           "en": "For a whole day in the mountains. It takes about two hours from the car park."}}},
               {"id": "own/00000000-0000-4000-8000-000000000009",
                "name": "Bar Mondknopf", "category": "bars",
                "lat": 49.0174, "lon": 12.0971, "address": "Musterweg 9, 93047 Regensburg",
                "extras": {"images": [], "recommended": false, "partner": false,
                  "note": {"de": "Klein und laut, am schönsten draußen auf der Treppe.",
                           "en": "Small and loud, at its best outside on the steps."}}},
               {"id": "own/00000000-0000-4000-8000-000000000010",
                "name": "Museum der verlorenen Knöpfe", "category": "culture",
                "lat": 49.0171, "lon": 12.0973, "address": "Musterweg 12, 93047 Regensburg",
                "extras": {"images": [], "recommended": false, "partner": false}},
               {"id": "own/00000000-0000-4000-8000-000000000011",
                "name": "Teigstube Klecks", "category": "restaurants",
                "lat": 49.0212, "lon": 12.0987, "address": "Beispielgasse 21, 93047 Regensburg",
                "phone": "+49 171 3920013",
                "extras": {"images": [], "recommended": false, "partner": false}},
               {"id": "own/00000000-0000-4000-8000-000000000012",
                "name": "Badeplatz Entenbucht", "category": "swimming",
                "lat": 49.0287, "lon": 12.1204,
                "extras": {"images": [], "recommended": false, "partner": false}}
             ]}
            """;

    private final EntityManager entityManager;

    DevDataSeeder(EntityManager entityManager) {
        this.entityManager = entityManager;
    }

    @Transactional
    void onStart(@Observes StartupEvent event) {
        seedIfMissing();
    }

    void seedIfMissing() {
        if (devDeviceExists()) {
            return; // seeded before — never touch what a developer changed since
        }
        List<?> defaultRoom = defaultRoomIds();
        if (defaultRoom.isEmpty()) {
            return; // room '1' renamed or deleted via the manager API — see below
        }
        long roomId = ((Number) defaultRoom.get(0)).longValue();
        seedExampleContent();
        seedActiveStay(roomId);
        seedDevice(roomId);
    }

    private boolean devDeviceExists() {
        Number count = (Number) entityManager
                .createNativeQuery("select count(*) from device where token_hash = :hash")
                .setParameter("hash", sha256Hex(DEV_DEVICE_TOKEN))
                .getSingleResult();
        return count.longValue() > 0;
    }

    /**
     * The default room of a new box ('Zimmer 1', code '1') — as a list, so its
     * absence is a fact and not an exception. A developer who deletes or
     * renames that room through the manager API would otherwise turn the next
     * {@code quarkus:dev} start into a {@code NoResultException} thrown from a
     * {@code StartupEvent} observer, i.e. an app that will not boot, with a
     * stack trace pointing at seeding rather than at the cause (review finding
     * 🟡-8). The seed is convenience and never a hard dependency: no room, no
     * seed, boot continues.
     */
    private List<?> defaultRoomIds() {
        return entityManager
                .createNativeQuery("select id from room where code = '1'")
                .setMaxResults(1)
                .getResultList();
    }

    /**
     * The previous static frontend config (`example-property.data.ts`,
     * since deleted) moved here verbatim, with the one contract-mandated
     * adaptation: the client-side {@code {guestName}} placeholder becomes the
     * server template {@code {stay.displayName}} (the only greeting
     * placeholder the template grammar knows).
     */
    private void seedExampleContent() {
        entityManager.createNativeQuery("update property set"
                + " brand_primary = '#f45aa8',"
                + " brand_primary_deep = '#cc49af',"
                + " brand_secondary = '#8a5cf6'"
                + " where id = 1")
                .executeUpdate();
        for (Map.Entry<String, Map<String, String>> language : PROPERTY_TRANSLATIONS.entrySet()) {
            Map<String, String> fields = language.getValue();
            entityManager.createNativeQuery("insert into property_translation"
                    + " (property_id, language, hero_subtitle, headline, paragraph,"
                    + "  standby_headline, standby_message)"
                    + " values (1, :language, :hero, :headline, :paragraph, :standbyHeadline, :standbyMessage)"
                    + " on conflict (property_id, language) do update set"
                    + " hero_subtitle = excluded.hero_subtitle,"
                    + " headline = excluded.headline,"
                    + " paragraph = excluded.paragraph,"
                    + " standby_headline = excluded.standby_headline,"
                    + " standby_message = excluded.standby_message")
                    .setParameter("language", language.getKey())
                    .setParameter("hero", fields.get("hero_subtitle"))
                    .setParameter("headline", fields.get("headline"))
                    .setParameter("paragraph", fields.get("paragraph"))
                    .setParameter("standbyHeadline", fields.get("standby_headline"))
                    .setParameter("standbyMessage", fields.get("standby_message"))
                    .executeUpdate();
        }
        enableEntry("wlan");
        enableEntry("transit");
        enableEntry("weather");
        seedActionCards();
        seedModuleContent("info", 2, INFO_CONTENT);
        seedModuleContent("wlan", 1, WLAN_CONTENT);
        seedModuleContent("transit", 1, TRANSIT_CONTENT);
        seedModuleContent("weather", 1, WEATHER_CONTENT);
        seedModuleContent("surroundings", 1, SURROUNDINGS_CONTENT);
        seedWidgets();
    }

    /** For entries a migration ships disabled; a dev kiosk shows them. */
    private void enableEntry(String key) {
        entityManager.createNativeQuery("update menu_item_config set enabled = true"
                + " where room_id is null and menu_item_key = :key")
                .setParameter("key", key)
                .executeUpdate();
    }

    /** Property-scope cards, only when none exist (0 cards is a valid config). */
    private void seedActionCards() {
        Number existing = (Number) entityManager
                .createNativeQuery("select count(*) from action_card_config where room_id is null")
                .getSingleResult();
        if (existing.longValue() > 0) {
            return;
        }
        for (int i = 0; i < CARDS.size(); i++) {
            entityManager.createNativeQuery("insert into action_card_config"
                    + " (room_id, sort_index, module_key, card_key) values (null, :sortIndex, :module, :card)")
                    .setParameter("sortIndex", i)
                    .setParameter("module", CARDS.get(i).module())
                    .setParameter("card", CARDS.get(i).card())
                    .executeUpdate();
        }
    }

    /** At property scope, only when no widget is chosen there. */
    private void seedWidgets() {
        entityManager.createNativeQuery("insert into widget_config (room_id, sort_index, module_key, widget_key)"
                + " select cast(null as bigint), sort_index, module_key, widget_key"
                + " from (values (0, 'weather', 'forecast'), (1, 'transit', 'departures'))"
                + " as seed (sort_index, module_key, widget_key)"
                + " where not exists (select 1 from widget_config where room_id is null)")
                .executeUpdate();
    }

    /** Keeps content that is already there. */
    private void seedModuleContent(String key, int schemaVersion, String content) {
        entityManager.createNativeQuery("insert into module_content (menu_item_key, schema_version, content)"
                + " values (:key, :version, cast(:content as jsonb)) on conflict (menu_item_key) do nothing")
                .setParameter("key", key)
                .setParameter("version", schemaVersion)
                .setParameter("content", content)
                .executeUpdate();
    }

    /** An active stay (checked in yesterday, out in 30 days) → OCCUPIED. */
    private void seedActiveStay(long roomId) {
        Number active = (Number) entityManager
                .createNativeQuery("select count(*) from stay where room_id = :roomId"
                        + " and status = 'BOOKED' and check_in <= now() and now() < check_out")
                .setParameter("roomId", roomId)
                .getSingleResult();
        if (active.longValue() > 0) {
            return;
        }
        entityManager.createNativeQuery("insert into stay"
                + " (room_id, display_name, check_in, check_out, status)"
                + " values (:roomId, 'Anna & Tom', :checkIn, :checkOut, 'BOOKED')")
                .setParameter("roomId", roomId)
                .setParameter("checkIn", Instant.now().minus(1, ChronoUnit.DAYS))
                .setParameter("checkOut", Instant.now().plus(30, ChronoUnit.DAYS))
                .executeUpdate();
    }

    /** Hash-only insert — the raw token never touches the database. */
    private void seedDevice(long roomId) {
        entityManager.createNativeQuery("insert into device (room_id, name, token_hash, created_at)"
                + " values (:roomId, 'Dev-Kiosk', :hash, now())")
                .setParameter("roomId", roomId)
                .setParameter("hash", sha256Hex(DEV_DEVICE_TOKEN))
                .executeUpdate();
    }

    private static String sha256Hex(String raw) {
        try {
            return HexFormat.of().formatHex(
                    MessageDigest.getInstance("SHA-256").digest(raw.getBytes(StandardCharsets.UTF_8)));
        } catch (NoSuchAlgorithmException e) {
            throw new IllegalStateException("SHA-256 unavailable", e);
        }
    }
}
