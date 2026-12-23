# Pagination

**Status:** ready-for-review

Growing lists loaded a page at a time from any REST paging style, plus an option that keeps the previous page on screen for numbered pages.

## Decisions

- A paginated list is one cache entry with a flat item list. It owns its loaded depth, so returning to it shows every loaded page (ADR-0011).
- The Page (which page to load) is opaque and inferred: skip/take, page number, cursor or anything else.
- The definition decides the next Page and the end. No total is ever needed, and the short-page rule for skip/take is documented as a recipe.
- The ref exposes the last Page Result as the server sent it, for optional extras such as a total.
- An invalidation or poll refetches all loaded pages in order and swaps them in at once, with no page limit in v1.
- A failed next page has its own error and leaves the list and `status` alone. Loading more again retries it.
- The app triggers `loadMore()`, and Gyro ships no scroll directive.
- `injectQuery` gets an opt-in to keep the previous data while new args load. `status()` tells old rows from new, so there is no extra signal. If the new args fail, the old rows go (added in design).
- One request at a time per list: loading more waits for a running refresh (added in design).
- `update` and `getQueryData` work on paginated lists as on normal ones; `setQueryData` does not, because Gyro cannot know which page follows a hand-written list.
- An optional item id lets Gyro drop duplicate items (ADR-0001).
- `ng-gyro/testing` can answer or fail each page separately.
- The demo gets an infinite scroll page and a numbered table page on the shared tasks, with skip/take in the mock API.
- Loading pages backwards, prefetching and a refresh limit are out of scope.
