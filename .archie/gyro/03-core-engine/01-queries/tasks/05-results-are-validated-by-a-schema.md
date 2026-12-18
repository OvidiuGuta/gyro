# 05 — Results are validated by a schema

**Epic:** 3.1
**Status:** todo
**Label:** ready-for-agent
**Blocked by:** #3
**Integration:** deferred to #9
**Builds:** Contract: `schema` on the query config, `data` typed as the schema's output, `SchemaValidationError extends Error` carrying the Standard Schema `issues`. Structure: the Standard Schema v1 interface copied into the library (ADR-0005). Dependencies: ArkType as a workspace-only devDependency for the demo and the schema specs.

**Demoable outcome:** The demo's task page validates its result with an ArkType schema, and a response that breaks the schema shows as the query's error.

- [ ] With a `schema`, `data`'s type is the schema's output type, with no generics written.
- [ ] A valid response reaches `data` as the schema's output.
- [ ] An invalid response sets `status` to `error` and `error` to a `SchemaValidationError` whose `issues` describe the failure; the invalid data never reaches `data`.
- [ ] `ng-gyro` declares no dependency on ArkType or any Standard Schema package.
