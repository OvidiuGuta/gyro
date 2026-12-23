# 07 — Test paginated queries page by page

**Epic:** 7
**Status:** todo
**Label:** ready-for-agent
**Blocked by:** #3, #5
**Integration:** deferred to #8
**Builds:** the `ng-gyro/testing` contract and the interceptor seam that passes the Page along (User Stories 52, 53)

**Demoable outcome:** A component test loads a paginated list one page at a time with `ng-gyro/testing`, choosing what each page answers.

- [ ] `expectOne` on a paginated definition returns a call whose `page` is the Page being loaded, for the first page and each later one.
- [ ] Flushing a Page Result runs the definition's own `items` and `nextPage`, so the component shows the items and knows whether there are more.
- [ ] Failing the first page's call shows as the query's error.
- [ ] Failing a later page's call leaves the loaded items in place, and `loadMore()` then makes a new call for the same page.
- [ ] `match` and `expectNone` accept a paginated definition and match on args.
- [ ] `stub` and `stubError` take a value or a function that receives the args and the `page`, and `clearStub` removes them.
- [ ] `testDefinition` on a paginated definition runs one page, the first by default, and gives access to `items`, `nextPage` and `tags`, with no component.
- [ ] Args, `page` and the flushed Page Result are typed from the definition, and a wrong one does not compile.
- [ ] The demo's feed component is tested with it, and `pnpm size` passes with `ng-gyro/testing` within 10 kB.
