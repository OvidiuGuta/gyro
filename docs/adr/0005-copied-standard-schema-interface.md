# The Standard Schema interface is copied, not depended on

`ng-gyro` carries its own copy of the Standard Schema v1 interface instead of depending on `@standard-schema/spec`, so consumers install nothing extra for optional validation. The spec invites copying, and the interface is about twenty lines of types. ArkType is added as a workspace-only devDependency so the demo and the schema tests prove `data` infers from a real validator rather than a hand-made stub. Decided while designing Epic 3.1, 2026-12-18.

## Consequences

- A future Standard Schema version means updating the copy by hand.
- ArkType never reaches the published package; any Standard Schema library works for consumers.
