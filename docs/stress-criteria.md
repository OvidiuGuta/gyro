# Sync Model Spike — Upfront Stress-Test Failure Criteria

These pass/fail criteria are recorded **before** stress-testing begins so that the spike can genuinely expose weaknesses in tag invalidation and force model amendments rather than merely confirming assumptions.

Each stress scenario runs against the shared task-tracker domain (`Task { id, title, status: 'open' | 'done', updatedAt, version }`) through the public spike client and MSW (`http`, `sse`, `ws`) handlers in Chromium.

---

## 1. Filtered Over-Invalidation

**Scenario:** Multiple filtered task list queries are active simultaneously (for example, `status=open` and `status=done`), alongside a task detail query and aggregate summary. A mutation edits an `open` task's `title` (its `status` remains `'open'`).

- **Pass criteria:**
  - The `status=open` list query and the edited task's detail query refetch and reflect the updated title.
  - The `status=done` list query triggers **0 refetches** when parameterized status tags (`taskTags.byStatus('open')`) are used.
  - When compared against a coarse `taskTags.all()` invalidation, the extra unnecessary fetch on `status=done` is explicitly logged and measured alongside the authoring cost of finer-grained tags.
- **Failure condition:**
  - Editing an `open` task's title causes `status=done` to refetch under fine-grained tags, OR achieving zero unnecessary refetches requires brittle, unergonomic tag boilerplate that does not scale to realistic filters.

---

## 2. SSE Event Burst (Thundering Herd)

**Scenario:** An active query is subscribed to an SSE invalidation channel (`GET /api/events`). A rapid burst of **10 invalidation events** targeting the same tag fires within **50ms**.

- **Pass criteria:**
  - **When idle:** All 10 events coalesce into **at most 1** network refetch.
  - **When a fetch is already in flight:** All 10 events coalesce into **at most 1 trailing refetch** after the in-flight request completes (never 10 parallel or queued requests).
  - Final subscriber signal state matches the latest server state.
- **Failure condition:**
  - More than 1 refetch fires while idle, or more than 1 trailing refetch fires while a request is already in flight, or the cache misses the latest server state because a burst event during an in-flight fetch was dropped instead of scheduling a trailing refetch.

---

## 3. Optimistic Update Rollback Race

**Scenario:** A mutation applies an optimistic write to cached task data and then **fails** on the server. While the optimistic mutation is in flight (before rollback), either an overlapping in-flight refetch completes or an incoming SSE invalidation triggers a refetch.

- **Pass criteria:**
  - After the failed mutation rolls back and all overlapping fetches settle, every subscriber's `data` signal converges on the **latest server truth**.
  - Zero optimistic payload leakage remains in the cache after rollback.
  - Zero stale pre-invalidation snapshot overwrites newer server truth during rollback.
- **Failure condition:**
  - Rollback restores a stale snapshot that clobbers newer server data, OR an overlapping refetch resolves with stale data while optimistic state is active, OR the failed optimistic value remains visible in any subscriber after settlement.

---

## 4. Multi-Page Paginated Feed Consistency

**Scenario:** A cursor-paginated task feed (`GET /api/tasks?cursor=...&limit=...`) has **3 loaded pages** subscribed, while a 4th page is not subscribed. A mutation inserts, edits, or deletes a task that affects the paginated feed and invalidates the feed tag.

- **Pass criteria:**
  - All 3 loaded pages converge to a consistent, deduplicated view of the server dataset: **0 duplicate task IDs** across pages and **0 dropped items** at page boundaries.
  - Unsubscribed pages trigger **0 refetches**.
  - Total refetch count and page-chaining strategy (e.g., sequential re-fetch of loaded pages vs. page-level invalidation) are recorded in the timeline and evaluated for refetch-storm risk.
- **Failure condition:**
  - Duplicate items appear across adjacent pages, items are silently dropped when a task is inserted or deleted on an earlier page, unsubscribed pages are refetched, or invalidation causes an unbounded refetch storm.

---

## 5. Authoring Ergonomics (Cross-Cutting)

- **Pass criteria:**
  - Static tags, parameterized tags, queries, and mutations are authored via `defineTag`, `defineQuery`, and `defineMutation` with pure TypeScript type inference — zero manual generic annotations at call sites and zero codegen.
- **Failure condition:**
  - Consumers must duplicate types manually, cast payloads, or maintain error-prone string tag literals across queries and mutations.
