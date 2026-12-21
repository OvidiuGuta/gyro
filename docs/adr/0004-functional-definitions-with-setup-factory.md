# Definitions are module exports with an optional setup factory

Queries, mutations and actions are defined at module level with `defineQuery` / `defineMutation` / `defineAction`, and grouped with ES modules (`import * as tasks from './tasks.api'`). A definition that needs DI takes a setup factory, `defineQuery(() => { const rest = inject(RestHelper); return config })`, which runs lazily, once per root injector, on first use. The cache lives per root injector too, so each app, TestBed and SSR request is isolated. Components pass the imported definition straight to `injectQuery`, with nothing else to inject. We chose this over definitions as fields of `@Injectable` services, because services make every call site inject the service first, ship every definition in the class whether used or not, and give a definition one identity per service instance. Decided while scoping Epic 3, 2026-12-18.

## Consequences

- A definition's identity is its module export, so one definition is one cache scope for the whole app. There are no component-scoped definitions.
- Grouping must stay in ES modules. Nesting definitions in a plain object (`{ tasks: { byId } }`) defeats tree shaking under esbuild.
- Definitions written inside services still work, because definitions are plain values, but that pattern is not the documented one.
