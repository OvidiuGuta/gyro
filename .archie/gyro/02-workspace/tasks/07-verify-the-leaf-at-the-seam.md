# 07 — Verify the leaf at the seam

**Epic:** 2
**Status:** todo
**Label:** ready-for-agent
**Blocked by:** #1, #2, #3, #4, #5, #6
**Integration:** this Task
**Builds:** Testing Decisions seam: the six root check commands, run from a clean install locally and by GitHub Actions on a real PR, with the Playwright and Vitest proof tests inside them.

**Demoable outcome:** The workspace Spec holds end to end: all six commands pass from a clean clone, CI passes on a real PR, and a deliberately failing change turns that PR red.

- [ ] The Spec's user stories hold at the seam: from a clean clone and install, `lint`, `typecheck`, `test`, `build`, `e2e` and `size` all pass locally, and all six pass in GitHub Actions on a real PR; a deliberately failing change pushed to that PR turns its checks red, and reverting it turns them green.
