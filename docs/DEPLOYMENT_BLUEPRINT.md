# FloraIQ — Production Deployment Blueprint

Covers how FloraIQ runs in production: containers, scaling, the scan queue,
storage, CI/CD, security and disaster recovery. Written for GCP (Cloud Run / GKE),
with the AWS equivalent next to each piece so either cloud works.

---

## 1. Service layout

| Service | Runs | Scales on | GCP | AWS |
|---------|------|-----------|-----|-----|
| `api` (Express, today's `server/`) | container | requests/s, CPU | Cloud Run | ECS Fargate |
| `inference-worker` (ai-service, gemini, disease) | container | queue depth | GKE + KEDA | ECS + SQS scaling |
| `mapping` (GBIF, forage, map tiles) | container | requests/s | Cloud Run | ECS Fargate |
| `analytics` (aggregates, cost, drift) | container | queue depth | Cloud Run jobs | ECS scheduled tasks |
| `admin` (quotas, model config) | container, internal only | fixed 1–2 | Cloud Run (IAP) | ECS behind ALB + Cognito |
| web client (`dist/public`) | static | CDN | Cloud Storage + Cloud CDN | S3 + CloudFront |
| Android app | Capacitor APK/AAB | — | Play Store | Play Store |

Each service has its own Dockerfile, its own service account, and is deployed on
its own. Today they are all one Express process; the split follows
`MICROSERVICES_MIGRATION.md`.

---

## 2. Traffic path

```
Phone / browser
   │ HTTPS
   ▼
Global HTTPS load balancer  ── Cloud Armor / AWS WAF (rate limits, bot rules)
   │
   ├── /            → CDN (static web build)
   ├── /api/identify, /api/disease → api  → publishes ScanRequested → queue
   ├── /api/chat    → api  → inference-worker (sync, 30 s budget)
   ├── /api/species → mapping
   └── /admin       → admin (identity-aware proxy, staff only)
```

- Multi-zone by default (Cloud Run is regional across zones; ECS tasks spread over
  3 AZs).
- Two regions for the API (e.g. `asia-southeast1` + `us-central1`) behind the
  global load balancer, so users land on the nearest one and a region outage
  fails over automatically.

---

## 3. Queue-based scan processing

- **Queue:** Pub/Sub (GCP) or SQS (AWS). Topic `scan-requested`, subscription per
  consumer (`inference`, `analytics`).
- **Flow:** `api` stores the compressed image in object storage, publishes
  `{scan_id, trace_id, image_key, user_id, geo}`, returns `202 {scan_id}`.
  Workers pull, run the model cascade, write the result, publish `species-inferred`.
- **Retries:** exponential backoff, max 5 attempts, then a **dead-letter topic**
  with an alert. Workers are idempotent on `scan_id` so a redelivery never
  writes a duplicate observation.
- **Backpressure:** the queue absorbs spikes; KEDA scales workers on
  `num_undelivered_messages` (target ~50 per worker, min 1, max 200). If the
  oldest message age passes 60 s, the client is told "taking longer than usual".
- **Per-user quota** is checked in `api` before publishing (Redis counter), so one
  account can't flood the queue or the AI budget.

---

## 4. Storage

| Data | Store | Notes |
|------|-------|-------|
| Scan images | Cloud Storage / S3 | private bucket, signed URLs, lifecycle → cold after 30 days |
| Users, sessions, observations | Supabase Postgres (or Cloud SQL / RDS Postgres) | PITR on, read replica for map queries |
| Hot data (token cache, quotas, GBIF cache, map tiles) | Memorystore / ElastiCache Redis | HA tier, 2 zones |
| Logs | Cloud Logging / CloudWatch | 30 days hot, export to bucket for 1 year |
| Metrics / traces | Cloud Monitoring + Cloud Trace / CloudWatch + X-Ray (OpenTelemetry SDK) | |

All stores encrypted at rest (provider-managed keys; CMEK/KMS for the images
bucket and database). TLS everywhere in transit.

---

## 5. CI/CD

GitHub Actions, one pipeline per service:

1. **On pull request:** install with `pnpm install --frozen-lockfile`,
   `pnpm check` (tsc), unit tests, `pnpm audit --prod`, build the Docker image,
   scan the image (Trivy). Must pass to merge.
2. **On merge to `main`:** build + push image tagged with the commit SHA to
   Artifact Registry / ECR, deploy to **staging**, run smoke tests against
   `/api/health` and one real identify call with a fixture image.
3. **Production:** manual approval in a GitHub Environment, then **canary**:
   Cloud Run traffic split 5% → 25% → 100% (or CodeDeploy canary on ECS), each
   step held 10 minutes while error rate and p95 latency are watched.
4. **Rollback:** any alert during the canary moves traffic back to the previous
   revision automatically. Manual rollback = re-point traffic to the last good
   revision; no rebuild needed because every image is kept by SHA.
5. **Android:** separate workflow builds the APK/AAB from the same commit, signs it
   with the keystore from GitHub Secrets, and attaches it to the GitHub release.

Database migrations (`supabase/migrations/*.sql`) run as a separate, gated step
before the app deploy, and are always backwards-compatible with the previous app
version so rollback never needs a schema rollback.

---

## 6. Security

- **Edge:** WAF with rate limiting per IP and per token, request size cap (15 MB
  for images), geo/bot rules.
- **Identity:** Supabase Auth JWTs verified server-side on every request (the fix
  in `server/routes.ts`). Admin plane behind IAP / Cognito with staff-only groups.
- **Service-to-service:** each service has its own service account / IAM role
  with only what it needs (e.g. the inference worker can read the images bucket
  and publish one topic, nothing else). Internal calls use OIDC tokens; no service
  is reachable from the internet except `api`, `mapping` and the CDN.
- **Secrets:** `GEMINI_API_KEY`, `OPENROUTER_API_KEY`, `HF_API_KEY`,
  `SUPABASE_SECRET_KEY` live in Secret Manager / AWS Secrets Manager, mounted at
  runtime, rotated every 90 days. Never in images, never in the repo, never in
  `VITE_*` variables (those end up in the browser bundle).
- **Data:** row-level security on every Supabase table; the public map only reads
  the anonymised `observations_public` view.
- **Supply chain:** Dependabot weekly, `pnpm audit` in CI, pinned base images,
  image scanning before deploy.

---

## 7. Observability

- Every request gets a `trace_id` at the load balancer and carries it through the
  queue message and every model call.
- Dashboards: requests/s, p50/p95/p99 latency, error rate per endpoint, queue
  depth and oldest message age, model fallback rate, cost per scan per model.
- Alerts (paged): error rate > 2% for 5 min, p95 identify > 8 s, dead-letter queue
  non-empty, AI spend over daily budget, database CPU > 80%.

---

## 8. Disaster recovery

| Scenario | RPO | RTO | How |
|----------|-----|-----|-----|
| Single zone down | 0 | ~0 | multi-zone services, HA Redis, HA Postgres |
| Region down | < 5 min | < 30 min | second region serving; promote cross-region DB replica |
| Bad deploy | 0 | < 5 min | canary auto-rollback / re-point traffic |
| Data corruption / bad migration | < 5 min | < 1 h | Postgres point-in-time recovery |
| Bucket deleted | 0 | < 1 h | object versioning + cross-region replication |
| AI provider outage | — | automatic | fallback cascade, then honest "try again" result |

Restore drills run quarterly: restore last night's backup into a scratch project
and run the smoke tests against it.
