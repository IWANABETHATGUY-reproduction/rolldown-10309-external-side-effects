import { nodeResolve } from '@rollup/plugin-node-resolve'

import { externalSideEffects } from './plugins/external-side-effects.mjs'

const INPUT = 'src/index.js'

/** sxzz's exact case: resolve `foo` normally, then hand back an external result. */
const externalizeAfterResolve = () => ({
  name: 'externalize-foo-after-resolve',
  async resolveId(id, importer, options) {
    if (id !== 'foo') return
    await this.resolve(id, importer, { ...options, skipSelf: true })
    return { id, external: true }
  },
})

/** The same, but explicitly stating the side-effect status. */
const externalizeWithFlag = () => ({
  name: 'externalize-foo-with-flag',
  resolveId(id) {
    if (id !== 'foo') return
    return { id, external: true, moduleSideEffects: false }
  },
})

const MODES = {
  bundled: {
    what: 'foo is bundled; node-resolve reads sideEffects: false',
    opts: { plugins: [nodeResolve()] },
  },
  'external-option': {
    what: 'foo externalized via the `external` option',
    opts: { external: ['foo'], plugins: [nodeResolve()] },
  },
  'external-plugin': {
    what: 'foo externalized by a plugin after this.resolve (the issue case)',
    opts: { plugins: [externalizeAfterResolve(), nodeResolve()] },
  },
  'external-explicit': {
    what: 'externalized + moduleSideEffects: false stated by hand',
    opts: { plugins: [externalizeWithFlag(), nodeResolve()] },
  },
  'external-resolved': {
    what: 'externalized + sideEffects read from package.json by our plugin',
    opts: { plugins: [externalSideEffects({ external: ['foo'] }), nodeResolve()] },
  },
}

async function build(bundler, name, mode) {
  const { [bundler]: factory } = await import(bundler)
  try {
    const bundle = await factory({
      input: INPUT,
      treeshake: true,
      logLevel: 'silent',
      ...mode.opts,
    })
    const { output } = await bundle.generate({ format: 'esm' })
    return output[0].code.trim()
  } catch (err) {
    return `<build failed: ${err.message}>`
  }
}

const bundlers = process.argv.slice(2)
for (const bundler of bundlers.length ? bundlers : ['rollup', 'rolldown']) {
  console.log(`\n${'='.repeat(64)}\n${bundler.toUpperCase()}\n${'='.repeat(64)}`)
  for (const [name, mode] of Object.entries(MODES)) {
    const code = await build(bundler, name, mode)
    const keepsImport = /^\s*import\s+["']foo["']/m.test(code)
    console.log(`\n--- ${name} — ${mode.what}`)
    console.log(`    bare \`import "foo"\` retained: ${keepsImport ? 'YES' : 'no'}`)
    console.log(
      code
        .split('\n')
        .map((l) => `    | ${l}`)
        .join('\n')
    )
  }
}
