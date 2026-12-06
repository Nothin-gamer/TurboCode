import { cp, mkdir, rm } from 'node:fs/promises'
import path from 'node:path'

/**
 * Build the desktop bundles.
 *
 * The whole agent harness is inlined into the main bundle, so the packaged app
 * does not resolve workspace packages or `node_modules` at runtime. `electron`
 * stays external: it is the host, not a dependency.
 */

const here = import.meta.dir
const root = path.resolve(here, '..')
const dist = path.join(root, 'dist')

const bundle = async (
  entrypoint: string,
  naming: string,
  label: string,
): Promise<void> => {
  const result = await Bun.build({
    entrypoints: [path.join(root, entrypoint)],
    outdir: dist,
    target: 'node',
    format: 'cjs',
    naming,
    external: ['electron'],
    minify: false,
    sourcemap: 'none',
  })
  if (!result.success) {
    throw new AggregateError(result.logs, `${label} bundle failed`)
  }
  for (const log of result.logs) console.warn(String(log))
}

const build = async () => {
  await rm(dist, { recursive: true, force: true })
  await mkdir(dist, { recursive: true })

  await bundle('main.ts', 'main.cjs', 'main')
  await bundle('preload.ts', 'preload.cjs', 'preload')

  await cp(path.join(root, 'renderer'), path.join(dist, 'renderer'), {
    recursive: true,
  })

  console.log('Bundled the desktop app into dist/.')
}

await build()
