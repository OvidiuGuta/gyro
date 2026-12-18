# 06 — CI workflow

**Epic:** 2
**Status:** in-progress
**Label:** ready-for-agent
**Blocked by:** #4, #5
**Integration:** deferred to #7
**Builds:** Structure: one GitHub Actions workflow running all six checks on every PR and on pushes to `main`, on the Node 24 LTS line with pnpm as pinned by `packageManager`. Contract: the six root scripts, `lint`, `typecheck`, `test`, `build`, `e2e` and `size`, run the same way locally and in CI.

**Demoable outcome:** Opening a PR runs `lint`, `typecheck`, `test`, `build`, `e2e` and `size` in GitHub Actions, each reported as its own check, and all pass.

- [ ] A PR against `main` triggers the workflow, and each of the six checks shows on the PR.
- [ ] A push to `main` triggers the same checks.
- [ ] CI installs with the pinned pnpm on Node 24 and installs the Chromium that `e2e` needs.
- [ ] Every check runs the same root script a developer runs locally.
- [ ] All six checks pass on the PR that adds the workflow.
