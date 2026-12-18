# Sync Model Spike — Verdict

**Decision:** **Confirmed with four structural amendments.** Tag invalidation holds up as Gyro's single synchronization primitive across mutations, polling, SSE invalidation channels, and cursor pagination — paired with optional direct cache writes (`setQueryData`) for WebSocket push payloads. All 8 deterministic Chromium scenarios (4 baseline + 4 stress) passed against the upfront criteria in [`docs/stress-criteria.md`](stress-criteria.md).

---

## 1. Observed Results Across All 8 Scenarios

Executed at the public spike client + MSW 3 (`http`, `sse`, `ws`) seam in Vitest Browser Mode (Chromium) via `src/scenarios/sync-model-scenarios.spec.ts`:

| Scenario | Upfront Criterion | Observed Result | Verdict |
| --- | --- | --- | --- |
| **Baseline 1 — Shared cache & dedup** | Concurrent subscribers share 1 GET; warm cache hits trigger 0 GETs; full unsubscribe drops active work | 3 subscribers (2 concurrent + 1 warm) → **1 GET**; `dedup:join`, `cache:hit`, `entry:inactive` verified | **Held** |
| **Baseline 2 — Cross-query mutation** | Mutations invalidate detail, affected lists, and summary in one pass; unsubscribed entries stay dormant | Create → **2 GETs** (open list + summary); update → **3 GETs** (detail + open list + summary); unsubscribed `task-2` → **0 GETs** | **Held** |
| **Baseline 3 — Polling** | Polls on interval via invalidation primitive, coalesces with in-flight fetches, stops on unsubscribe | `poll:coalesce` prevented overlapping fetches; **0** ticks or requests after final unsubscribe | **Held** |
| **Baseline 4 — Realtime SSE + WS** | SSE invalidations drive targeted refetches; WS direct writes update signals with 0 refetches | SSE → **2 GETs** (`byId` + `open` list, `done` untouched); WS `setQueryData` → **0 GETs**; disconnect stops all updates | **Held** |
| **Stress 1 — Filtered over-invalidation** | Editing an `open` task's title triggers 0 refetches on `status=done` under fine-grained tags; coarse overhead measured | Fine-grained (`taskTags.byStatus('open')`) → **0** `status=done` refetches; coarse (`taskTags.all()`) → **1** unnecessary `status=done` refetch | **Held (with ergonomic caveat)** |
| **Stress 2 — 10-event SSE burst** | 10 events in 50ms → ≤1 refetch when idle, ≤1 trailing refetch when in flight | Idle burst → **1 GET**; in-flight burst → **2 GETs** total (1 in-flight + **1 trailing**), converged on latest server state | **Held (requires coalescing + trailing flag)** |
| **Stress 3 — Optimistic rollback race** | Failed optimistic write overlapping refetch or SSE settles on latest server truth with 0 leakage | Both overlapping-refetch and overlapping-SSE races rolled back cleanly onto latest server truth; **0** optimistic leakage, **0** stale clobbering | **Held (requires layered optimistic model)** |
| **Stress 4 — 3-page paginated feed** | Delete/edit/insert across 3 loaded pages → 0 duplicates, 0 dropped items, 0 unsubscribed-page refetches | Delete/edit/insert each revalidated **3 GETs** sequentially; **0** duplicates, **0** dropped items, **0** page-4 fetches; unsubscribed feed → **0 GETs** | **Held (with O(N) revalidation trade-off)** |

---

## 2. What Held vs. What Showed Friction

### What Held Strongly
- **Single mental model:** Mutations, polling, SSE invalidations, and paginated feeds all funnel through one tag-to-query index and one invalidation pipeline.
- **Pure TypeScript inference (`defineTag`, `defineQuery`, `definePaginatedQuery`, `defineMutation`):** Zero manual generic annotations at call sites and zero codegen. `NoInfer<TArgs>` / `NoInfer<TResult>` kept tag and invalidation resolvers cleanly inferred from `fetch` and `mutate`.
- **Direct cache writes coexist cleanly:** `setQueryData` updates authoritative `serverData` and bumps `serverVersion`, so WebSocket push updates compose safely with optimistic layers and tag invalidations.

### Friction & Weak Spots Observed
1. **Naive invalidation fails burst and in-flight races:** Without a short **coalescing window** (`coalesceMs`) and a per-entry **trailing-refetch flag** (`pendingRefetch`), rapid SSE bursts either trigger duplicate parallel requests or drop invalidations that arrive while a fetch is already in flight.
2. **Naive snapshot-and-restore optimistic rollback corrupts state under races:** Capturing `prev` before a mutation and writing it back on error clobbers newer server truth delivered by an overlapping refetch or SSE event. Separating authoritative `serverData` (with a monotonic `serverVersion`) from a stack of **optimistic layers** eliminated every race cleanly.
3. **Filtered tag granularity shifts burden onto mutation authors:** Fine-grained parameterized tags (`taskTags.byStatus(status)`) cleanly eliminated unnecessary refetches on `status=done`, *provided* filtered list queries opt out of subscribing to the coarse `taskTags.all()` tag. However, mutations that can change a filter attribute (e.g., `status: 'open' -> 'done'`) must remember to invalidate both the old and new filter tags, and optimistic updates across multiple filtered views (`api.tasks.updateOptimistic`) require repetitive `setQueryData` calls per cached filter variant.
4. **Multi-page cursor pagination incurs O(N) sequential refetches on invalidation:** Revalidating `N` loaded cursor pages sequentially from page 1 guarantees 0 duplicates and 0 dropped items at page boundaries (even when deletes shift cursors), and respects per-subscriber page depth so unsubscribed pages are never fetched. The trade-off is `N` sequential HTTP requests per invalidation — acceptable for typical 2–5 page feeds, but a refetch-storm risk for very deep infinite scrolls unless paired with direct cache writes or max-revalidation bounds.

---

## 3. Structural Amendments Carried Into Production Epics

1. **Two-stage invalidation coalescing (Epic 3 & Epic 5):** Support both a configurable time-window coalescer (for realtime bursts) and a per-entry `pendingRefetch` trailing flag (so invalidations arriving mid-flight coalesce into at most one trailing fetch after settlement). Polling uses a non-trailing coalesce (`poll:coalesce`) so slow responses never queue back-to-back polls.
2. **Layered optimistic state + server-version guard (Epic 6):** Never overwrite authoritative `serverData` directly during optimistic apply. Maintain `serverData` + monotonic `serverVersion` separately from ordered `optimisticLayers`, compute effective signal values by folding active layers over `serverData`, and guard manual `rollback` hooks against clobbering a newer `serverVersion`.
3. **Fine-grained tag guidance & filtered-list ergonomics (Epic 3 & Epic 6):** Keep `defineTag` static and parameterized factories as the core contract, document the coarse-vs-filtered tag rule (filtered lists should subscribe only to their filter tag when avoiding cross-filter refetches matters), and provide a predicate/tag-targeted helper in Epic 6 so optimistic mutations can patch matching cached list entries without enumerating every filter argument combination by hand.
4. **Page-depth-tracked sequential cursor-chain revalidation (Epic 7):** Track active page depth per subscriber (`Map<subscriberId, loadedPageCount>`) so invalidation revalidates only the active depth sequentially from the initial cursor, deduplicates by optional `getItemId`, drops unsubscribed tail pages on partial unsubscribe, and exposes a configurable cap or direct-patch escape hatch for deep feeds.
