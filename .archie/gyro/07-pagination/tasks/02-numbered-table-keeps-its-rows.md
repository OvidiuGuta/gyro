# 02 — Numbered table keeps its rows

**Epic:** 7
**Status:** done
**Label:** ready-for-agent
**Blocked by:** #1
**Integration:** deferred to #8
**Builds:** `keepPreviousData` on `QueryOptions` for `injectQuery` with the "`keepPreviousData`" behaviour, the header links, the `/table` page with its query, and the `ng-gyro` size limit raised to 6.25 kB (User Stories 47 to 51, 55)

**Demoable outcome:** On `/table`, going to another page keeps the old rows on screen, dimmed, until the new ones arrive.

- [x] `/table` shows 10 tasks a page, newest first, with page numbers worked out from the total. The page is kept in the URL and survives the back button.
- [x] With "Slow pages" on, going to a new page keeps the old rows, dimmed, until the new rows replace them. The table is never blank in between.
- [x] A background refresh of the page on screen does not dim it.
- [x] Going back to a page already loaded shows it at once.
- [x] After "Fail next page", going to a new page shows an error and none of the old page's rows.
- [x] While previous data shows, `status` is `pending`, `isFetching` is true and `isLoading` is false.
- [x] Changing args several times before any answer arrives keeps the last loaded data until the final args load.
- [x] A Cache Update to the previous args' entry shows in the data still on screen.
- [x] `SKIP` and `reset()` clear the previous data.
- [x] A query without the option behaves exactly as before.
- [x] `pnpm size` passes with the `ng-gyro` limit at 6.25 kB.

## Proof

_Built on:_ 7ff55e28a4ec7416f4d611be243b07ad08dd2208

- `/table` shows 10 a page, newest first, page numbers from the total, page in the URL and the back button — test: `projects/demo/src/app/tasks/tasks.api.spec.ts` › `resolves 10 tasks a page, newest first, with the full count`; `projects/demo/src/app/tasks/task-table/task-table.spec.ts` › `shows the tasks of the page in the URL, each linking to its own page, with page numbers worked out from the total`, `goes back to a loaded page with the back button, showing it at once with no request`, passing · app: 103 tasks gave 10 rows from 103 down and 11 page links; page 2 was `/table?page=2`, and back returned to page 1
- Old rows stay, dimmed, until the new ones replace them — test: `projects/demo/src/app/tasks/task-table/task-table.spec.ts` › `keeps the old rows, dimmed, until the rows of the new page replace them`, passing · app: with "Slow pages" on, sampling every 15 ms saw only page 1's 10 rows dimmed, then page 2's 10 rows
- A background refresh does not dim — test: `projects/demo/src/app/tasks/task-table/task-table.spec.ts` › `does not dim the rows while the page on screen refreshes in the background`, passing · app: "SSE update" with "Slow pages" on never dimmed the table
- A page already loaded shows at once — test: `projects/ng-gyro/src/lib/keep-previous-data.spec.ts` › `shows args already cached at once, and keeps their data for the next args`, passing · app: back to page 1 was full and undimmed within 80 ms with "Slow pages" on
- A failed page shows an error and none of the old rows — test: `projects/demo/src/app/tasks/task-table/task-table.spec.ts` › `shows an error and none of the old page's rows when the new page fails, keeping the page numbers`, passing · app: "Fail next page", then page 5 → "Could not load this page." and no rows
- `pending`, fetching and not loading while previous data shows — test: `projects/ng-gyro/src/lib/keep-previous-data.spec.ts` › `keeps the data as pending and fetching, but not loading, until the new args load`, passing
- Several quick args changes keep the last loaded data — test: `projects/ng-gyro/src/lib/keep-previous-data.spec.ts` › `keeps the last loaded data through several args changes, until the final args load`, passing
- A Cache Update to the previous entry shows — test: `projects/ng-gyro/src/lib/keep-previous-data.spec.ts` › `shows a Cache Update to the previous args' entry in the data still on screen`, passing
- `SKIP` and `reset()` clear the previous data — test: `projects/ng-gyro/src/lib/keep-previous-data.spec.ts` › `drops the previous data on SKIP`, `drops the previous data on reset(), whether the ref re-attaches after a render` and `at once`, passing
- Without the option nothing changes — test: `projects/ng-gyro/src/lib/inject-query.spec.ts` › `resets to an empty loading entry when the args change, until the new data arrives`, passing with the file unedited
- `pnpm size` passes at 6.25 kB — gate: `ng-gyro` 5.64 kB of 6.25 kB
