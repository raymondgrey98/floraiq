# FloraIQ — Global-Scale Event-Driven Architecture

Target: **10 million AI image scans / day** (~115 scans/s average, ~1,000/s peak)
from mobile devices worldwide. This document redesigns FloraIQ from a request/response
monolith into an event-sourced, event-driven platform, keeping the current domain
model (identify → enrich → persist → map) but treating every scan as an immutable event.

---

## 1. Domain boundaries

Five isolated domains, each owning its data and deployable independently:

| Domain | Responsibility | Owns |
|--------|----------------|------|
| **Ingestion** | Accept uploads, validate, compress, mint `scan_id`/`trace_id`, emit `ScanRequested` | Object storage (raw images), ingest event log |
| **AI Inference** | Multi-model orchestration, confidence reconciliation, structured output | Model routing config, inference result events |
| **Species/Data** | Taxonomy enrichment (GBIF/iNat), observation records, user collections | Observations store, taxonomy cache |
| **Mapping/Analytics** | Materialized geo-views, aggregates, drift metrics | Read models, tile aggregates |
| **Control Plane** | Auth, RBAC, quotas, admin, billing, model config | Users, roles, quotas, audit log |

Domains communicate **only** through events on the bus or through published,
versioned APIs — never by reaching into each other's databases.

---

## 2. Event flow (one scan)

```
Camera ──HTTPS──▶ Ingestion API
   │                 │  validate + compress (sharp) + store raw → S3/GCS
   │                 │  emit ScanRequested{scan_id, trace_id, user_id, s3_key, geo}
   ▼                 ▼
 (202 Accepted, scan_id) ───▶ Ingest topic (Kafka/PubSub)
                                   │
                                   ▼
                        AI Inference workers (consumer group, autoscaled)
                        ├─ route: Gemini(primary) → OpenRouter(fallback) → HF edge(degraded)
                        ├─ reconcile confidence across models
                        └─ emit SpeciesInferred{scan_id, candidates[], model, confidence, trace_id}
                                   │
                     ┌─────────────┼──────────────┐
                     ▼             ▼              ▼
             Species/Data     Analytics      Notification
             consumer         consumer       consumer
             ├ GBIF/iNat      ├ aggregates   └ push "scan ready"
             │  enrichment    ├ drift hooks     to device (WebSocket/FCM)
             └ emit           └ materialized
               ObservationRecorded   views
```

The mobile client gets an immediate `202 { scan_id }`, then subscribes (WebSocket
or FCM push) for the final `SpeciesInferred`/`ObservationRecorded` result. No
request is blocked on model latency.

---

## 3. Event sourcing & data model

**Immutable scan log** is the source of truth. Every state transition is an
appended event, never an update:

- `ScanRequested` — image accepted, raw stored
- `InferenceStarted` / `InferenceSucceeded` / `InferenceFailed` (per model attempt)
- `SpeciesInferred` — reconciled result, **versioned** (`schema_version`, `model_version`)
- `ObservationRecorded` — enriched, persisted
- `ScanFailed` — terminal failure after fallback exhaustion

Event store: append-only Postgres table (partitioned by day) or Kafka with
infinite retention + compacted topics.

**Derived (materialized) read models**, rebuildable by replaying events:
- `observations_current` — latest state per scan for fast user queries
- `species_geo_tiles` — pre-aggregated counts per H3/geohash cell for the map
- `model_cost_daily` — cost & latency per model per day
- `species_trends` — rolling counts for analytics

Versioned AI outputs mean a model upgrade never overwrites history: a re-inference
appends a new `SpeciesInferred` with a higher `model_version`; read models pick the
newest, but the audit trail is intact.

---

## 4. AI orchestration

**Cascade with circuit breakers per model:**

```
route(scan):
  for model in [Gemini-Flash, OpenRouter-Gemma, HF-edge]:
    if breaker[model].open: continue
    try:
      r = infer(model, image, timeout=budget[model])
      breaker[model].record_success()
      return normalize(r, model)
    except (timeout, 5xx, malformed):
      breaker[model].record_failure()   # opens after N failures in window
      continue
  return degraded_result()   # honest "unable to identify", confidence 0
```

**Confidence reconciliation:** when two models return within the same request
(e.g. Gemini + iNaturalist CV), reconcile by:
1. If top candidates agree on species → boost confidence (max of the two).
2. If they disagree → return both, flag `needs_review`, use the higher-confidence
   candidate as primary but never above 0.85.
3. Normalize every model to the **same output schema** (`scientificName`,
   `commonNames`, `confidence ∈ [0,1]`, `riskLevel ∈ {safe,caution,dangerous}`) —
   enforced with a Zod/JSON-schema validator at the domain boundary. Malformed
   model JSON is rejected and counts as an inference failure, never propagated.

**Degraded/offline mode:** HuggingFace MobileNet-class models are small enough to
run on-device (Capacitor + TF-Lite) for basic plant-disease classification when
the network is unavailable; results sync as `ScanRequested` events when connectivity
returns.

---

## 5. Observability

- **Distributed tracing:** `trace_id` minted at ingestion, propagated on every
  event and every upstream call (OpenTelemetry). One trace spans
  camera → ingest → each model attempt → enrichment → persistence.
- **Structured logging:** JSON logs keyed by `trace_id`/`scan_id`, shipped to a
  central store (Loki/Cloud Logging).
- **Metrics:** latency histogram and **cost per inference** per model, queue depth,
  breaker state, fallback rate — Prometheus/Cloud Monitoring.
- **Drift detection:** anomaly hooks on the `SpeciesInferred` stream — sudden
  shifts in confidence distribution, fallback rate, or "unknown" rate trigger
  alerts (model regression or upstream outage).

---

## 6. Scalability assumptions

- **10M scans/day** ≈ 115/s mean, plan for 10× peak = ~1,150/s.
- **Ingestion** is stateless behind a load balancer; scales on CPU/RPS.
- **AI workers** scale on **queue depth** (KEDA/HPA on lag), not CPU — inference
  is I/O-bound on upstream APIs. Backpressure is the queue itself; ingestion keeps
  accepting (202) while workers drain.
- **Object storage** (S3/GCS) is effectively unbounded; raw images lifecycle to
  cold storage after 30 days.
- **Read models** are horizontally partitioned by geo cell (map) and user id
  (collections). Postgres read replicas + Redis for hot tiles.
- **Cost control:** free-tier models first, breaker + per-user quota (control
  plane) cap spend; cost-per-inference metric feeds a budget alarm.

---

## 7. Failure modes

| Failure | Detection | Response |
|---------|-----------|----------|
| Primary model down | breaker opens on 5xx/timeout | fallback cascade, then degraded result |
| All models down | cascade exhausted | `ScanFailed`, client shows retry, event retained for replay |
| Queue backlog | consumer lag metric | autoscale workers; ingestion stays up (async) |
| Enrichment (GBIF) slow | 4 s timeout | persist without enrichment, backfill later |
| Poison event | consumer retry limit | dead-letter queue, alert, manual replay |
| Read-model corruption | checksum/anomaly | rebuild by replaying the immutable log |

Because the scan log is immutable and enrichment/read-models are derived, any
downstream corruption is recoverable by replay — the system has no single
unrecoverable state.
