# FloraIQ — Strangler-Fig Microservices Migration Plan

Goal: decompose the current React + Capacitor / Express / Supabase / multi-model AI
monolith into domain services **without a rewrite and without production downtime**.
New services are introduced beside the monolith and progressively take ownership;
each phase is independently shippable and reversible.

---

## Service boundaries (target state)

| Service | Extracted from | API surface | Data owned |
|---------|----------------|-------------|------------|
| **Auth Gateway** | `extractUserId`, Supabase auth | Token verify, RBAC, quota check | users, roles, quotas |
| **AI Inference** | `server/ai-service.ts`, `gemini.service.ts`, `disease.service.ts` | `POST /infer`, `POST /disease` | model config, inference events |
| **Data Service** | `observations`, `chat_*` tables + routes | `observations`, `chat` CRUD | observations, sessions, messages |
| **Mapping Service** | `/species/forage`, GBIF, map views | geo queries, tiles | geo read models |
| **Analytics Service** | (new) | aggregates, drift, cost | materialized views, metrics |

Inter-service communication: **synchronous** REST for read paths that need an
immediate answer (auth verify), **asynchronous** events (Kafka/PubSub) for the
scan lifecycle so no service blocks on another's latency.

---

## Migration phases

### Phase 0 — Seams & safety net (no behavior change)
- Add the **anti-corruption / abstraction layer**: wrap every cross-domain call in
  the monolith behind an interface (`IInferenceClient`, `IDataClient`,
  `IAuthClient`) that today just calls the in-process function.
- Add contract tests for each `/api/*` endpoint (request/response shape) — these
  become the regression gate for every later phase.
- Stand up CI, a staging environment, and structured logging with `trace_id`.
- **Rollback:** trivial — nothing extracted yet.

### Phase 1 — Auth Gateway
- Extract token verification (the fix already added: real
  `supabase.auth.getUser`) into a standalone Auth service exposing
  `POST /verify → {user_id, roles}`.
- Monolith's `extractUserId` calls the gateway instead of verifying inline; cache
  verified tokens for their TTL (Redis) to avoid a round-trip per request.
- **Risk mitigation:** run gateway in "shadow" mode first (verify in both places,
  compare, log mismatches) before cutting over.
- **Rollback:** flip `IAuthClient` back to the in-process implementation.

### Phase 2 — AI Inference extraction (highest value)
- Move `ai-service.ts` + `gemini.service.ts` + `disease.service.ts` into an
  Inference service behind `POST /infer` and `POST /disease`.
- Introduce the queue: `/api/identify` in the monolith publishes `ScanRequested`
  and returns `202 {scan_id}`; the Inference service consumes and emits
  `SpeciesInferred`. Keep a synchronous compatibility shim so existing clients
  that expect an immediate body still work during transition (block on the result
  event with a timeout).
- **Risk mitigation:** dual-run — route a small % of traffic (canary) through the
  new service, compare outputs against the monolith path.
- **Rollback:** route 100% back to the in-process path via feature flag.

### Phase 3 — Data Service + database separation
- Give the Data service ownership of `observations` and `chat_*`. Other services
  stop querying Supabase directly and call the Data API.
- **Schema evolution:** move to the event-sourced model incrementally — add the
  append-only `scan_events` table alongside the existing tables; write to both
  (dual-write) while backfilling read models; then read from the derived
  `observations_current` view; finally retire direct table access.
- **Eventual consistency:** the map/analytics read models lag the write model by
  seconds; the UI already shows "processing" state, so this is user-invisible.
- **Rollback:** dual-write means the legacy tables stay authoritative until the
  cutover flag is set; revert the flag to fall back.

### Phase 4 — Analytics & Mapping isolation
- Analytics service consumes the event stream to build aggregates, cost, and drift
  metrics — purely additive, no client dependency, zero migration risk.
- Mapping service takes over `/species/forage` and serves the anonymized
  `observations_public` view + pre-aggregated geo tiles.
- **Rollback:** these are read-only consumers; disabling them removes features but
  cannot corrupt state.

### Phase 5 — Frontend API decoupling & control-plane separation
- Point the client at an **API gateway** (single entry) that routes to services;
  remove the monolith's role as an aggregator.
- Extract the admin/control plane (quotas, model config, billing) last, behind
  strict RBAC.
- **Rollback:** gateway routes can be repointed at the monolith per-endpoint.

---

## Caching strategy during migration

- **Auth:** verified-token cache (Redis, TTL = token expiry) to keep the new
  gateway hop cheap.
- **Taxonomy:** GBIF/iNat responses cached (Redis, 24 h) — cuts enrichment load
  and upstream rate-limit risk.
- **Geo tiles:** pre-aggregated map cells cached hot (Redis), rebuilt from events.
- Caching is introduced **before** extracting a service so the extraction doesn't
  add latency the user can feel.

---

## Zero-downtime & risk principles

1. **Every phase dual-runs** (shadow or canary) before cutover, and every cutover
   is a feature flag, not a deploy.
2. **Contract tests from Phase 0** gate every merge — a service can't change a
   response shape without a failing test.
3. **Dual-write during data moves** keeps the legacy store authoritative until the
   new store is proven, so rollback is a flag flip, never a data restore.
4. **Additive services first** (Analytics, Mapping) build confidence in the event
   bus before the risky write-path extraction (Data service).
5. No phase depends on a later phase; the migration can pause indefinitely at any
   phase boundary in a stable state.
