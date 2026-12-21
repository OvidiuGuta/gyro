# 05 — Results are validated by a schema

**Epic:** 3.1
**Status:** done
**Label:** ready-for-agent
**Blocked by:** #3
**Integration:** deferred to #9
**Builds:** Contract: `schema` on the query config, `data` typed as the schema's output, `SchemaValidationError extends Error` carrying the Standard Schema `issues`. Structure: the Standard Schema v1 interface copied into the library (ADR-0005). Dependencies: ArkType as a workspace-only devDependency for the demo and the schema specs.

**Demoable outcome:** The demo's task page validates its result with an ArkType schema, and a response that breaks the schema shows as the query's error.

- [x] With a `schema`, `data`'s type is the schema's output type, with no generics written.
- [x] A valid response reaches `data` as the schema's output.
- [x] An invalid response sets `status` to `error` and `error` to a `SchemaValidationError` whose `issues` describe the failure; the invalid data never reaches `data`.
- [x] `ng-gyro` declares no dependency on ArkType or any Standard Schema package.

## Proof

_Built on:_ 00dc39b

- With a `schema`, `data`'s type is the schema's output type, with no generics — test: `projects/ng-gyro/src/lib/inject-query.spec.ts` › `defineQuery with a schema` › `types data as the schema's output, for a config and a Setup Factory, with no generics`, passing under `pnpm typecheck`.
- A valid response reaches `data` as the schema's output — test: `projects/ng-gyro/src/lib/inject-query.spec.ts` › `defineQuery with a schema` › `puts a valid response in data as the schema's output` and `waits for a schema whose validate is async`, passing · app: opened `/tasks/1` → "Write the sync ADR" rendered after passing the ArkType `TaskSchema`.
- An invalid response sets `error` to a `SchemaValidationError` with `issues`, and never reaches `data` — test: `projects/ng-gyro/src/lib/inject-query.spec.ts` › `defineQuery with a schema` › `reports an invalid response as a SchemaValidationError carrying its issues, keeping it out of data`; `projects/demo/src/app/tasks/task-detail/task-detail.spec.ts` › `shows an error when the task the API serves breaks its schema`, passing. not driven: the mocks always serve valid tasks, so the browser cannot reach the invalid case.
- `ng-gyro` declares no dependency on ArkType or any Standard Schema package — diff: `projects/ng-gyro/src/lib/standard-schema.ts` is the copied interface (ADR-0005); `arktype` sits only in the root devDependencies, and neither `projects/ng-gyro/package.json` nor `dist/ng-gyro/package.json` mentions it. not driven: a package fact.
