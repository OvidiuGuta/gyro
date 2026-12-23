# 02 — Numbered table keeps its rows

**Epic:** 7
**Status:** todo
**Label:** ready-for-agent
**Blocked by:** #1
**Integration:** deferred to #8
**Builds:** `keepPreviousData` on `QueryOptions` for `injectQuery` with the "`keepPreviousData`" behaviour, the header links, the `/table` page with its query, and the `ng-gyro` size limit raised to 6.25 kB (User Stories 47 to 51, 55)

**Demoable outcome:** On `/table`, going to another page keeps the old rows on screen, dimmed, until the new ones arrive.

- [ ] `/table` shows 10 tasks a page, newest first, with page numbers worked out from the total. The page is kept in the URL and survives the back button.
- [ ] With "Slow pages" on, going to a new page keeps the old rows, dimmed, until the new rows replace them. The table is never blank in between.
- [ ] A background refresh of the page on screen does not dim it.
- [ ] Going back to a page already loaded shows it at once.
- [ ] After "Fail next page", going to a new page shows an error and none of the old page's rows.
- [ ] While previous data shows, `status` is `pending`, `isFetching` is true and `isLoading` is false.
- [ ] Changing args several times before any answer arrives keeps the last loaded data until the final args load.
- [ ] A Cache Update to the previous args' entry shows in the data still on screen.
- [ ] `SKIP` and `reset()` clear the previous data.
- [ ] A query without the option behaves exactly as before.
- [ ] `pnpm size` passes with the `ng-gyro` limit at 6.25 kB.
