# A paginated list is one cache entry holding a flat list

A paginated query caches all its loaded pages as one entry whose data is a single flat list of items, and the entry owns how many pages are loaded. Every component reading the same query and args sees the same items, and coming back to a list shows every page loaded before. We chose this over the per-subscriber depth of ADR-0001 point 4, because one entry with one value is how every other query works, and slicing data per component adds code for a rare case. The item list is flat, not a list of pages, so a paginated query can carry the same Typed Tag as a plain list and one Cache Update reaches both. Supersedes ADR-0001 on depth; sequential revalidation from the first page still holds. Decided while scoping Epic 7, 2026-12-23.

## Consequences

- A component that wants fewer items than are loaded slices the list itself.
- The Page, the value saying which page to load, is opaque to the engine, so skip/take, page numbers and cursors all work under any name. The engine cannot know a page's requested size, so the definition decides where the list ends, for example on a page shorter than `take`.
- Response fields outside the items, such as an optional total, are read from the last Page Result, as the server sent it. A Cache Update does not change them.
- `setQueryData` does not accept a paginated query: a hand-written list has no Page to continue from.
- One entry runs one request at a time, so loading more waits for a running refresh. After an edit to a deep list the next page can take a few requests longer, but the list never has a gap.
