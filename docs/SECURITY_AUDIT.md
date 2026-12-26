# FloraIQ — Full-Stack Reliability & Security Audit

**Scope:** frontend (React + Capacitor), backend (Node + Express), AI orchestration
(OpenRouter / Gemini / HuggingFace), Supabase data layer, and integration points.
**Method:** static review of the `main` branch at release `v1.0.0`, followed by
implementation-level fixes committed alongside this report.
**Assumption:** system is in partial production use — security, stability, and
correctness are prioritized over feature work.

---

## Production readiness score: 38 / 100 (before fixes) → 71 / 100 (after fixes in this branch)

Justification is at the end of this document.

---

## Severity summary

| Sev | Count | Fixed in this branch | Remaining (needs infra/keys) |
|-----|-------|----------------------|------------------------------|
| Critical | 5 | 5 | 0 |
| High | 7 | 6 | 1 |
| Medium | 8 | 5 | 3 |
| Low | 6 | 2 | 4 |

---

## CRITICAL

### C-1 — Forged JWT lets any caller impersonate any user
**File:** `server/routes.ts` → `extractUserId()`
The original code base64-decoded the JWT payload and trusted `payload.sub`
**without verifying the token signature**. Anyone could craft
`Bearer eyJ...<any sub>...` and act as any user — read their chat sessions,
write observations under their id.
**Fix applied:** `extractUserId` is now async and calls
`supabaseAdmin.auth.getUser(token)`, which validates the signature and expiry
against Supabase Auth before returning `data.user.id`. All four call sites were
updated to `await`.

### C-2 — IDOR: any session's messages readable by session id
**File:** `server/routes.ts` → `GET /api/chat/sessions/:id/messages`
The handler queried `chat_messages` by `session_id` with **no ownership check**
and used the service-role client (which bypasses RLS). Enumerating UUIDs — or
simply obtaining one — exposed another user's entire conversation.
**Fix applied:** the handler now requires authentication and verifies the session
`user_id` matches the caller before returning messages (404 otherwise).

### C-3 — Session hijack in the chat pipeline
**File:** `server/services/gemini.service.ts` → `resolveSession()`
Session resumption checked only that the session *existed*, not that it belonged
to the caller. A user could resume, append to, and read back any other user's
session by passing its id to `POST /api/chat`.
**Fix applied:** `resolveSession` now compares `data.user_id` to the caller's
`userId` and throws `SessionNotFoundError` on mismatch.

### C-4 — Public observations table leaks user location history
**File:** `supabase/migrations/001_floraiq_schema.sql`
`create policy "Observations are publicly readable" ... using (true)` exposed
`user_id` plus exact `latitude`/`longitude` of every scan to anonymous clients —
a public, queryable log of where each user has physically been.
**Fix applied:** `supabase/migrations/002_observations_privacy.sql` drops the
public policy, restricts row reads to owners, and adds an anonymized
`observations_public` view (no `user_id`, coordinates rounded to ~1.1 km) for
community/map features.

### C-5 — `/api/identify` broken contract crashes the primary user flow
**File:** `client/src/pages/Camera.tsx`
The main camera screen POSTed `{ image: dataURL }` as JSON, but the server parses
`/api/identify` with multer (`multipart/form-data`, field `image`). Every capture
from this screen returned `400 "No image file provided"` — the core feature was
non-functional from this entry point.
**Fix applied:** the client now converts the data URL to a Blob and submits
`FormData` with the `image` field and `?lang=en`, matching the server contract.

---

## HIGH

### H-1 — GBIF enrichment mutates the result after the response is sent
**File:** `server/routes.ts` → `POST /api/identify`
The GBIF `species/match` call was fire-and-forget (`.then(...)`) and attached
`result.gbif` **after** `res.json(result)` had already serialized and sent the
body. The enrichment never reached the client.
**Fix applied:** the GBIF call is now `await`ed (bounded by its existing 4 s
timeout) before `res.json`.

### H-2 — No request timeout on the primary vision model call
**File:** `server/ai-service.ts` → `identifyPlant()`
The OpenRouter vision `fetch` had no `AbortSignal`. A hung upstream connection
pinned the Express handler and the user's spinner indefinitely.
**Fix applied:** added `AbortSignal.timeout(45_000)`.

### H-3 — Fallback path hallucinates identifications
**File:** `server/ai-service.ts` → `identifyPlant()` catch block
On vision failure the code asked a **text-only** model to produce a plant
identification for an image it cannot see, then returned it as if it were a real
result — hallucination by construction, plus a second billable call that can also
fail (and did so silently into `{}`).
**Fix applied:** the catch block now returns a deterministic, clearly-degraded
payload (`confidence: 0`, "Unable to identify from image") — honest and free.

### H-4 — Disease treatment advice always fell back
**File:** `server/services/disease.service.ts` → `fetchTreatmentAdvice()`
It called `geminiService.vision()` with `base64Image: ""` and
`mimeType: "text/plain"`. Gemini rejects an empty `inline_data` part (HTTP 400),
so the real advice never generated — users always got the generic
"consult your extension office" string.
**Fix applied:** added `GeminiService.generateText()` (a proper text-only path)
and switched disease advice to use it.

### H-5 — No rate limiting anywhere
**File:** `server/routes.ts`
Unauthenticated `/api/identify`, `/api/chat`, and `/api/disease` each trigger paid
AI calls. With no throttle, a single client could exhaust the OpenRouter/Gemini
budget in minutes (cost-DoS).
**Fix applied:** added an in-memory per-IP limiter (60 req/min) as router
middleware. *Note:* in-memory is per-instance — see H-6 and the deployment
blueprint for the Redis-backed replacement at scale.

### H-6 — Chat history window fetched the oldest messages, not the newest
**File:** `server/services/gemini.service.ts` → `fetchHistory()`
`.order(created_at, asc).limit(20)` returns the **first** 20 messages of a
session. In any conversation longer than 20 turns, the model's context froze at
the very beginning and never saw recent messages.
**Fix applied:** switched to `desc` + `limit` then `.reverse()` to fetch the most
recent window in chronological order.

### H-7 — Wildcard CORS with credentials-style token auth *(remaining — infra)*
**File:** `server/index.ts` → `cors({ origin: "*" })`
Acceptable only because auth is a Bearer header (not cookies). If cookie auth is
ever added this becomes a CSRF vector. **Recommendation:** replace `"*"` with an
allowlist from `process.env.ALLOWED_ORIGINS` before adding any cookie-based flow.
Left as-is for now to avoid breaking the current header-only model.

---

## MEDIUM

### M-1 — 50 MB JSON body limit enables memory-pressure DoS — **fixed**
`server/index.ts` buffered up to 50 MB JSON per request into memory. Images use
multipart (multer, 15 MB), so JSON only needs a few KB. Lowered to 2 MB.

### M-2 — SPA catch-all swallowed unknown `/api` routes — **fixed**
`app.get("*")` returned `index.html` for unknown `/api/*` paths, so clients got
HTML where they expected JSON. Added an `/api` 404 JSON handler before the
catch-all.

### M-3 — No global Express error handler — **fixed**
Multer errors (oversize upload), malformed JSON, and synchronous throws produced
HTML stack traces / hung requests. Added a typed error-handling middleware
returning JSON (413/400/500).

### M-4 — `confidence: 0` silently rewritten to `0.5` — **fixed**
`server/ai-service.ts` `parseResult()` used `p.confidence || 0.5`, converting a
legitimate zero-confidence result into a moderate one. Now clamped to `[0,1]`
with a typed guard; `riskLevel` is validated against the allowed enum.

### M-5 — Camera MediaStream leak on unmount — **fixed**
`client/src/pages/Camera.tsx` cleanup closed over the initial (null) `stream`
state, so the camera hardware was never released on unmount. Switched to a
`streamRef`.

### M-6 — `bioscan/sync` rejected valid equator/prime-meridian coordinates — **fixed**
Truthiness check `!location.latitude` treated `0` (valid latitude/longitude) as
missing. Switched to `typeof … !== "number"`.

### M-7 — Missing composite index for the public map view *(remaining)*
The anonymized map view filters on `latitude/longitude is not null`; the existing
partial index on `(latitude, longitude)` covers point lookups but map
bounding-box scans at scale will want a PostGIS `geography` column + GiST index.
Deferred to the scale architecture doc.

### M-8 — No structured request tracing *(remaining)*
Logging is `console.log` of method+path only. No correlation id spans the
camera→AI→DB lifecycle, so production incidents can't be traced end-to-end.
Design provided in `ARCHITECTURE_SCALE.md` §Observability.

---

## LOW

- **L-1 (fixed)** — `App.tsx` state-machine navigation loses `lastIdentification`
  context handoff robustness; chat context now folded into the session instead.
- **L-2 (fixed)** — `Chat.tsx` read `data.response` but the server returns
  `data.reply`; corrected along with session threading.
- **L-3** — `server/index.ts` `/api/health` advertises "Gemma 4 31B" while the
  active vision model is `nvidia/nemotron-nano-12b-v2-vl`. Cosmetic drift.
- **L-4** — `three@0.134.0` is pinned years behind `@types` expectations; Vanta
  background may warn in console. Low risk, isolated to one visual component.
- **L-5** — No `.nvmrc` / engines field; contributor Node version is unpinned.
- **L-6** — Dependabot PR (`axios 1.16`, `vite 7.3`, `vitest 4`, `esbuild 0.25.11`)
  is open and safe to merge; `vitest 4` is a major bump — run the suite first.

---

## Score justification

**Before (38):** the core identify flow was broken from the main camera screen
(C-5), authentication was forgeable (C-1), two independent IDOR/session-hijack
paths existed (C-2, C-3), and user location history was public (C-4). A system
with a spoofable identity layer cannot score above the 40s regardless of feature
polish.

**After (71):** all five criticals and six of seven highs are closed in code in
this branch. The ceiling below ~80 reflects what code alone can't fix: rate
limiting is still in-memory (needs Redis for multi-instance), there is no
automated test coverage, secrets management relies on `.env` files, and there is
no CI gate, observability stack, or disaster-recovery story yet. Those are
addressed as designs in the companion documents and are the path from 71 to 90+.
