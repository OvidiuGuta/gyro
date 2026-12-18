# 05 — Add multi-page paginated list invalidation

**Epic:** 1
**Status:** todo
**Label:** ready-for-agent
**Blocked by:** #2
**Integration:** deferred to #7
**Builds:** Cursor-paginated query support (`GET /api/tasks` with `cursor` and `limit`) and page-aware tag invalidation in the spike engine.

**Demoable outcome:** Loading three pages of the task feed and then inserting, editing or deleting a task updates the loaded pages consistently without duplicate items, dropped items across page boundaries or refetches of unsubscribed pages.

- [ ] A paginated query loads successive cursor pages on demand and exposes accumulated items and next-page availability through reactive signals.
- [ ] Inserting, editing or deleting a task while three pages are loaded invalidates the paginated feed and reconciles the loaded pages so no items are duplicated or silently dropped across page boundaries.
- [ ] Pages that are no longer subscribed are not refetched on invalidation.
- [ ] Any refetch overhead or authoring friction observed under multi-page invalidation is clearly visible in the structured timeline for the final verdict.
