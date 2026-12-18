# 05 — Add multi-page paginated list invalidation

**Epic:** 1
**Status:** done
**Label:** ready-for-agent
**Blocked by:** #2
**Integration:** deferred to #7
**Builds:** Cursor-paginated query support (`GET /api/tasks` with `cursor` and `limit`) and page-aware tag invalidation in the spike engine.

**Demoable outcome:** Loading three pages of the task feed and then inserting, editing or deleting a task updates the loaded pages consistently without duplicate items, dropped items across page boundaries or refetches of unsubscribed pages.

- [x] A paginated query loads successive cursor pages on demand and exposes accumulated items and next-page availability through reactive signals.
- [x] Inserting, editing or deleting a task while three pages are loaded invalidates the paginated feed and reconciles the loaded pages so no items are duplicated or silently dropped across page boundaries.
- [x] Pages that are no longer subscribed are not refetched on invalidation.
- [x] Any refetch overhead or authoring friction observed under multi-page invalidation is clearly visible in the structured timeline for the final verdict.

## Proof

_Built on:_ 3157578cf4fa8756dbdb552bbbddf3abadfc8a37

- A paginated query loads successive cursor pages on demand and exposes accumulated items and next-page availability through reactive signals — test: `src/engine/pagination.spec.ts` › `loads successive cursor pages on demand and exposes accumulated items and next-page availability through reactive signals` and `src/engine/define.spec.ts` › `infers paginated query args, item, cursor, and page types without manual annotations`, passing
- Inserting, editing or deleting a task while three pages are loaded invalidates the paginated feed and reconciles the loaded pages so no items are duplicated or silently dropped across page boundaries — test: `src/engine/pagination.spec.ts` › `reconciles 3 loaded pages on delete, edit, and insert without duplicate or dropped items across page boundaries` and `coalesces overlapping invalidations into a single trailing revalidation and stops early when dataset shrinks`, passing
- Pages that are no longer subscribed are not refetched on invalidation — test: `src/engine/pagination.spec.ts` › `does not refetch pages that are no longer subscribed on invalidation`, passing
- Any refetch overhead or authoring friction observed under multi-page invalidation is clearly visible in the structured timeline for the final verdict — test: `src/engine/pagination.spec.ts` › `records multi-page refetch overhead and sequential cursor-chain strategy in the structured timeline`, passing
