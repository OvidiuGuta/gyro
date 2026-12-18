# 06 — CI workflow

**Epic:** 2
**Status:** done
**Label:** ready-for-agent
**Blocked by:** #4, #5
**Integration:** deferred to #7
**Builds:** Structure: one GitHub Actions workflow running all six checks on every PR and on pushes to `main`, on the Node 24 LTS line with pnpm as pinned by `packageManager`. Contract: the six root scripts, `lint`, `typecheck`, `test`, `build`, `e2e` and `size`, run the same way locally and in CI.

**Demoable outcome:** Opening a PR runs `lint`, `typecheck`, `test`, `build`, `e2e` and `size` in GitHub Actions, each reported as its own check, and all pass.

- [x] A PR against `main` triggers the workflow, and each of the six checks shows on the PR.
- [x] A push to `main` triggers the same checks.
- [x] CI installs with the pinned pnpm on Node 24 and installs the Chromium that `e2e` needs.
- [x] Every check runs the same root script a developer runs locally.
- [x] All six checks pass on the PR that adds the workflow.

## Proof

_Built on:_ e804860e2a739f9caebf2ff2758701956662c5f5

- A PR against `main` triggers the workflow, and each of the six checks shows on the PR — diff: `.github/workflows/ci.yml:7`, `pull_request` on `main`, and `ci.yml:26`, one matrix job per check · app: PR #2 at `5f22403` → run 50329365892 shows six checks, `lint`, `typecheck`, `test`, `build`, `e2e`, `size`
- A push to `main` triggers the same checks — diff: `.github/workflows/ci.yml:9`, `push` on `main`, same job · not driven: no push to `main` until merge
- CI installs with the pinned pnpm on Node 24 and installs Chromium for `e2e` — diff: `.github/workflows/ci.yml:31` (pnpm from `packageManager`), `:35` (Node 24), `:41` (Chromium with deps, e2e only) · app: the e2e job log shows "Successfully updated pnpm to v11.22.0", "node: v24.24.0" and `playwright install --with-deps chromium`
- Every check runs the same root script a developer runs locally — diff: `.github/workflows/ci.yml:43`, `pnpm ${{ matrix.check }}`, against the scripts in `package.json`
- All six checks pass on the PR that adds the workflow — app: PR #2 at `5f22403`, all six checks `pass` (build 25s, e2e 36s, lint 18s, size 20s, test 31s, typecheck 19s); e2e log "1 passed"
