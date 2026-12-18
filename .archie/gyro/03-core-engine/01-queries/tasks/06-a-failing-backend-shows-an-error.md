# 06 — A failing backend shows an error

**Epic:** 3.1
**Status:** done
**Label:** ready-for-agent
**Blocked by:** #2
**Integration:** deferred to #9
**Builds:** Contract: `error: Signal<unknown>`, a thrown handler error reaching `error` untouched. The Spec's decisions on failed fetches: no automatic retries; an errored entry retried on the next subscribe.

**Demoable outcome:** When the backend fails, the demo shows an error instead of the tasks, and revisiting the page tries again.

- [x] A handler that throws sets `status` to `error`, and `error` holds exactly the thrown value.
- [x] A failed fetch sends one request: nothing is retried automatically.
- [x] Subscribing again to an errored entry fetches again, and a success clears `error`.
- [x] The demo shows an error message when the list or task request fails.

## Proof

_Built on:_ 6698307

- A handler that throws sets `status` to `error`, and `error` holds exactly the thrown value — test: `projects/ng-gyro/src/lib/inject-query.spec.ts` › `injectQuery` › `reports a throwing handler as the error status, holding exactly the thrown value`, passing.
- A failed fetch sends one request; nothing is retried automatically — test: `projects/ng-gyro/src/lib/inject-query.spec.ts` › `injectQuery` › `retries nothing automatically after a failed fetch`, passing.
- Subscribing again to an errored entry fetches again, and a success clears `error` — test: `projects/ng-gyro/src/lib/inject-query.spec.ts` › `injectQuery` › `fetches again when an errored entry is subscribed again, and a success clears the error`, passing.
- The demo shows an error message when the list or task request fails — test: `projects/demo/src/app/tasks/task-list/task-list.spec.ts` › `shows an error instead of the tasks when GET /api/tasks fails`; `projects/demo/src/app/tasks/task-detail/task-detail.spec.ts` › `shows an error for an unknown id`, passing · app: opened `/tasks/99` → the 404 showed "Could not load this task." The list's failure is not driven, because the mocks never fail `GET /api/tasks`.

No production code changed: the engine built in #2–#3 already behaved this way, and each new test was checked by breaking the engine on purpose.
