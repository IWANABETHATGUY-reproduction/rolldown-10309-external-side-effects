import { existsSync, readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import { createFilter } from '@rollup/pluginutils'

function findPackage(specifier, importer) {
  const base = importer && !importer.includes('\0') ? importer : fileURLToPath(import.meta.url)
  let entry
  try {
    entry = createRequire(base).resolve(specifier)
  } catch {
    return null
  }

  let dir = path.dirname(entry)
  for (;;) {
    const pkgPath = path.join(dir, 'package.json')
    if (existsSync(pkgPath)) {
      const pkg = JSON.parse(readFileSync(pkgPath, 'utf8'))
      if (pkg.name) return { pkg, pkgRoot: dir, entry }
    }
    const parent = path.dirname(dir)
    if (parent === dir) return null
    dir = parent
  }
}

// Mirrors how @rollup/plugin-node-resolve reads the field: a boolean applies to the
// whole package, an array holds globs, and a pattern without a `/` is expanded to
// `**/<pattern>`. See https://webpack.js.org/guides/tree-shaking/
function sideEffectFilter(pkg, pkgRoot) {
  const field = pkg.sideEffects
  if (typeof field === 'boolean') return () => field
  if (Array.isArray(field)) {
    const globs = field.map((p) => (p.includes('/') ? p : `**/${p}`))
    return createFilter(globs, null, { resolve: pkgRoot })
  }
  return null
}

/**
 * Applies a package's `sideEffects` field to modules that are left external.
 *
 * node-resolve computes this too, but discards it as soon as a module is marked
 * external — it returns `false` from resolveId in that case — so externals always
 * fall back to "assume side effects". This plugin covers that path.
 */
export function externalSideEffects({ external = [] } = {}) {
  const cache = new Map()

  const isExternal = (source) => external.some((e) => source === e || source.startsWith(`${e}/`))

  return {
    name: 'external-side-effects',

    resolveId(source, importer) {
      if (!isExternal(source)) return null

      if (!cache.has(source)) {
        const found = findPackage(source, importer)
        const filter = found && sideEffectFilter(found.pkg, found.pkgRoot)
        cache.set(source, filter ? { filter, entry: found.entry } : null)
      }

      const hit = cache.get(source)

      // No usable field — leave it external and let Rollup assume side effects.
      if (!hit) return { id: source, external: true }

      return {
        id: source,
        external: true,
        moduleSideEffects: hit.filter(hit.entry),
      }
    },
  }
}
