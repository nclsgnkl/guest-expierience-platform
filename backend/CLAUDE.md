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
  (roles `admin`, `device`); never `@PermitAll` at class level. The two
  deny-unannotated properties stay on.
- Errors via `ApiErrors`, not bare `jakarta.ws.rs` exceptions (they send no
  body).
- No SQL, bind-parameter or request-body logging.

## Database, scheduling, config
- Flyway only. Nothing is deployed yet; from the first deployment on, **never
  edit an applied migration**, comments included
  (checksum).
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
