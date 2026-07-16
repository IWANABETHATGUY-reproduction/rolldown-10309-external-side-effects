# rolldown#10309 — `sideEffects` and externalized modules

Does a bundler still apply a package's `"sideEffects": false` after a plugin marks that
package **external**? Compares rollup 4.62.2 against rolldown 1.2.0 on the exact case from
[this comment](https://github.com/rolldown/rolldown/issues/10309#issuecomment-4988003117).

```
pnpm install
pnpm compare            # both bundlers
pnpm compare:rollup
```

## The case

`foo` declares `"sideEffects": false`. `createThing` is imported by `src/dep.js` but only
reachable through `unused`, which `src/index.js` never re-exports — so the import survives
only if the bundler assumes `foo` has side effects.

## Result

`import "foo"` retained in the output:

| mode | rollup | rolldown |
| --- | --- | --- |
| `bundled` — foo bundled, node-resolve reads the field | no | no |
| `external-option` — `external: ['foo']` | **YES** | **YES** |
| `external-plugin` — plugin externalizes after `this.resolve` | **YES** | **YES** |
| `external-explicit` — `moduleSideEffects: false` stated by hand | no | no |
| `external-resolved` — field read from package.json by a plugin | no | no |

**Rollup behaves exactly like rolldown.** Externalizing drops the package's side-effect
metadata in both, and both remove the bare import as soon as the resolve result states
`moduleSideEffects: false`. This matches what @IWANABETHATGUY described as expected: once a
module is external, the resolver no longer reads `node_modules/foo/package.json`.

Rollup has no built-in way to recover it either. `@rollup/plugin-node-resolve` *does* compute
`hasModuleSideEffects` from the field, but discards it the moment the module turns out to be
external — it bails out with `return false`:

```js
// @rollup/plugin-node-resolve/dist/es/index.js:1358
if (resolvedResolved) {
  // Handle plugins that manually make the result external
  if (resolvedResolved.external) {
    return false;
  }
```

`treeshake.moduleSideEffects` can be a `(id, external) => boolean` function, but it is handed
only the specifier — nothing reads the manifest for you.

## Workaround

`plugins/external-side-effects.mjs` resolves the package, walks up to its `package.json`, and
applies the field to the external result — reusing the same webpack semantics node-resolve
uses internally (boolean applies package-wide; an array holds globs; a pattern without a `/`
is expanded to `**/<pattern>`). That is the `external-resolved` row above.

This is the rollup-side equivalent of sxzz's request to have `packageJsonPath` make rolldown
read the field: today the information has to be supplied by the plugin, in both bundlers.
