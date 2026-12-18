# 06 — A failing backend shows an error

**Epic:** 3.1
**Status:** todo
**Label:** ready-for-agent
**Blocked by:** #2
**Integration:** deferred to #9
**Builds:** Contract: `error: Signal<unknown>`, a thrown handler error reaching `error` untouched. The Spec's decisions on failed fetches: no automatic retries; an errored entry retried on the next subscribe.

**Demoable outcome:** When the backend fails, the demo shows an error instead of the tasks, and revisiting the page tries again.

- [ ] A handler that throws sets `status` to `error`, and `error` holds exactly the thrown value.
- [ ] A failed fetch sends one request: nothing is retried automatically.
- [ ] Subscribing again to an errored entry fetches again, and a success clears `error`.
- [ ] The demo shows an error message when the list or task request fails.
