# backend/ — conventions

Java 21 + Quarkus + Maven, imperative (no reactive).

## Structure (BCE by feature)
- `de.gxp.<feature>` with `boundary` (`*Resource`), `control` (public `*Control`
  plus package-private helpers and repositories), `entity` (`@Entity`, mappers).
  Cross-cutting code lives in `de.gxp.infrastructure`.
- A Boundary method is one delegating line. `@Transactional` and all logic sit
  on the Control.
- Other features may only use a feature's Control; entities never leave it.
  Only entities and repositories touch JPA/Panache. Architecture tests in
  `de.gxp.architecture` enforce this.
- Controls take and return generated DTOs; mappers are hand-written.
- Section modules: `de.gxp.modules.<key>.{boundary,control,entity}`, contract in
  `api/modules/<key>.yaml`; `de.gxp.modulespi` and `de.gxp.modulehost` are the
  core side. The core never references a module; a module uses only the SPI, its
  own generated types and `ApiErrors`. The host stores module content; a module
  may also own database tables.

## Section modules
The Javadoc in `de.gxp.modulespi` is the contract; the kiosk's half is in
`frontend/CLAUDE.md`. `SectionModule` is required, the rest is added as needed:
`LiveDataModule`, `HomeModule` (cards), `WidgetModule`, `NightlyModule`,
`ImageModule` (uploaded images), `FileModule` (files such as map tiles).
- What a room is offered and can set comes only from here; the kiosk just shows
  it. A new card or widget is only offered: a manager has to choose it.
- `PlacesModule`: places and routes for another module's map, which gets them in `liveData` as `RoomPlaces`.
- Keys of cards, widgets and fields and the values of choices are stored: renaming
  one loses what was chosen. Values name things by themselves, not by an id that
  changes with the next import.
- `guestView` and live data are stored on the kiosk until the stay ends: nothing in
  them that the guest may not see, nothing that reaches beyond the room.
- While the module is still getting its data, the answer says so (`loading`), so
  that the kiosk waits instead of showing "not available".
- "Not known yet" and "none" differ, in live data as in the choices of a field
  (`null` and empty): what the guest chose is kept in the first case only.

## Contract-first
- `api/openapi.yaml` is the source of truth; `packages/api-client/` is
  generated, committed, never hand-edited. Change contract → `./mvnw verify` →
  commit together.
- `oneOf` needs `useOneOfInterfaces` (jaxrs execution) **and**
  `openapiNormalizer=SIMPLIFY_ONEOF_ANYOF=false` (plugin-wide), otherwise the
  build passes with a wrong discriminator.
- One contract tag per Boundary.

## Security
- Every Boundary method has exactly one of `@PermitAll` / `@RolesAllowed`
  (roles `admin`, `device`, and `preview`, which only reads the guest API);
  never `@PermitAll` at class level. The two deny-unannotated properties stay on.
- Errors via `ApiErrors`, not bare `jakarta.ws.rs` exceptions (they send no
  body).
- No SQL, bind-parameter or request-body logging.

## Database, scheduling, config
- Flyway only, files named `V1.0.0.001__topic.sql`: product version, then a
  number from 001. Until the first productive version (alpha), existing
  migrations may be changed, merged or removed; the box's database is then set
  up anew. **From the first version that goes into production, never edit a
  shipped migration**, comments included (checksum).
- `@Scheduled` only in `de.gxp.infrastructure.scheduler`, never on a Boundary:
  one delegating call, cron (not `every`), `concurrentExecution = SKIP`, catch
  `RuntimeException` and log the class name only. New jobs must be listed in
  `ScheduledJobInventoryTest`.
- A threshold that gates a hard-to-reach state gets a small `%dev` value next
  to the production one.
- No new extensions without asking (no Quartz, Lombok, mapping frameworks,
  Elytron, smallrye-jwt).

## Tests
- `quarkus-junit` + `rest-assured` against real contract paths; Postgres via
  Dev Services (needs Docker).
- Seed devices with `DeviceFixtures`, not through the pairing flow.
