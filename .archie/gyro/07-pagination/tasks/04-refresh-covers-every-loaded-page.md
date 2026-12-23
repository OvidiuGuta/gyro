# 04 — A refresh covers every loaded page

**Epic:** 7
**Status:** todo
**Label:** ready-for-agent
**Blocked by:** #3
**Integration:** deferred to #8
**Builds:** the "One request at a time per list", "A refresh", "Overlaps" and "Nobody watching" behaviours, and a poll that comes due while a page loads (User Stories 29 to 36)

**Demoable outcome:** With several pages loaded on `/feed`, a change on the server updates the whole list in one step, with no gaps, no repeats and no jump back to the first page.

- [ ] With 3 pages loaded, an "SSE update" sends 3 requests in order and the list then changes once, still showing 3 pages.
- [ ] After an insert or a delete on the server, a refresh leaves no task repeated and none missing.
- [ ] The old list stays complete until the refresh is done, and stays as it was if any page of the refresh fails, with the error in `error` and `status`.
- [ ] A refresh of a list that became shorter stops at its new end and sends no further requests.
- [ ] Reaching the bottom during a refresh shows the loading sign at once, and the next page loads when the refresh is done, whether it succeeded or failed.
- [ ] An invalidation during a next page lets that page land, then refreshes every page, the new one included.
- [ ] With a next page and a Trailing Refetch both waiting, the next page loads first and the refresh then covers it.
- [ ] A poll refreshes every loaded page. One that comes due while a next page loads runs right after it, and loading more does not restart the countdown.
- [ ] A list nobody shows is marked stale with no request. Returning to it shows it at once and refreshes every page behind it.
- [ ] When the last component leaves, a running request finishes and a waiting next page is dropped.
- [ ] A list evicted or reset during a refresh sends no further page requests.
