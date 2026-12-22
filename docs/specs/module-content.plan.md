# Plan: module host + guest WiFi (temporary, delete after the feature)

## Approach
- One key (`info`, `wlan`) names module and menu entry: paths, packages, fragments, content row.
- Backend: `de.gxp.modulespi` (interfaces/records only), `de.gxp.modulehost.{boundary,control,entity}`,
  `de.gxp.modules.<key>.{boundary,control}`. Core never references a module; modules see only the SPI,
  their own generated API/DTOs and `ApiErrors`.
- SPI: `SectionModule<C>` (key, content class, schemaVersion, guestView(content, ctx)),
  `ModuleContentStore` (implemented by the host), context with room, stay, languages and text
  validate/resolve. Discovery `@All List<SectionModule<?>>`; two modules with one key fail startup.
- Host omits a failing module (parse, version, guestView); logs key + exception class only.
- Table `module_content(menu_item_key PK/FK, schema_version, content jsonb object)`.
  No room/stay columns yet (later: add them and replace the PK by `unique nulls not distinct`
  over key + room + stay; nothing references the table; guestView already gets both).
  No `org.hibernate` in the entity (guard): upsert natively with `cast(:content as jsonb)`, read as text.
- Wire: `GuestMenuItem.module` is the guest view itself (free-form object, no wrapper); the item's
  `key` selects the module. Contract fragments `api/modules/<key>.yaml` via `$ref`, a `title` per schema.
- Frontend: `core/modules/module-api.ts` (definition: key, parse (never throws), resolve, component;
  `GUEST_MODULES` token); `modules/index.ts` is the only file naming modules; eager loading.

## A. Backend host, `info` moves (frontend build stays red until B)
- [x] SPI, host, `V11` (create table, drop the two info tables), move `info` into its module
- [x] Contract: free-form `module`; drop `GuestModule`, `oneOf`, its pom flags, `GuestModuleContractTest`
- [x] `GET`/`PUT /api/manager/modules/info` (admin); validate limits (map values by hand), languages, placeholders
- [x] Audit in the host store's write (class must be `*Control`), no values in the entry
- [x] Guards: `modules/*` count as features without entity, `modulespi` as non-feature; new
      `ModuleIsolationTest` (text scan, incl. module DTO names); extend pinned boundary list,
      audit count, operation floors, Flyway head
- [x] Tests: duplicate key fails startup, module keys exist in the catalogue, entry without module
- [x] `quarkus.datasource.jdbc.additional-jdbc-properties.logServerErrorDetail=false`
      (Postgres "Failing row contains ..." would put the WiFi password into logs)

## B. API docs, test menu entries, frontend registry
- [ ] Serve the bundled contract: third execution of the existing generator (`openapi-yaml`) to
      `META-INF/openapi.yaml`, `mp.openapi.scan.disable=true`; the denied-test reads that bundle
      (raw `$ref` paths would be skipped silently). Verify Authorize with the bearer scheme.
- [ ] Docs on in `%prod` (`swagger-ui.always-include=true`, `validator-url=none`: no external call);
      one switch env var for `smallrye-openapi.enabled` + `swagger-ui.enabled`, in compose + README;
      rewrite the old comments in `application.properties` and `OpenApiDisabledTest`
- [ ] V8 keeps only `wlan`; the other seven entries (+ translations, enabled) move to `DevDataSeeder`;
      adapt `MenuFixtures`/catalogue tests to create what they need. Drop the local dev DB.
- [ ] Frontend `core/modules/` + `modules/info/`, remove `core/guest/module-registry.ts` and the info union;
      Vitest specs for import boundary and unique keys; german-literals scans `modules/` except `*.texts.ts`
- [ ] Module structure in `backend/CLAUDE.md` and `frontend/CLAUDE.md` (replace outdated lines)

## C. GATE: WiFi screen mockup (no screen code before the owner approves)
- [ ] Mockup at 1024x768, light + dark, WPA / open / long values / with note; refine with owner
- [ ] Record the approved design in `docs/design/screens-inhouse/wlan.md`

## D. WiFi backend
- [ ] `api/modules/wlan.yaml`, `GET`/`PUT /api/manager/modules/wlan`
- [ ] Validate: SSID 1-32 bytes UTF-8; WPA password 8-63; open = no password; note optional
- [ ] Dev seed; tests: validation, admin-only, guest payload, audit and logs free of the password

## E. WiFi frontend
- [ ] Check `qrcode-generator` licence, then add it; set UTF-8 byte encoding (default mangles umlauts)
- [ ] `modules/wlan/`: definition, component, own de/en texts, per the approved design
- [ ] Payload `WIFI:T:WPA;S:..;P:..;H:true;;` (`T:nopass` when open), escape `\ ; , : "`; tests
- [ ] SVG, dark on light in both themes, quiet zone, no page scroll (check in a real browser)
- [ ] Manual: scan with an iPhone and an Android phone, incl. umlaut/special-character values
