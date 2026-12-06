import { createHash } from 'node:crypto'
import { readdir, readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'

/**
 * Writes `SHA256SUMS.txt` beside the installers a build produced.
 *
 * Nothing is signed, so a checksum is the only way a download can be checked
 * against the build that made it. The file lists every artifact in `release/`.
 */

const releaseDir = path.join(import.meta.dir, '..', 'release')
const checksumFile = 'SHA256SUMS.txt'

const files = (await readdir(releaseDir).catch(() => null))?.filter((name) =>
  /\.(exe|zip|7z|msi|blockmap)$/i.test(name),
)

if (!files || files.length === 0) {
  console.error(`No installers found in ${releaseDir}. Run the packaging step first.`)
  process.exit(1)
}

const lines: string[] = []
for (const name of files.sort()) {
  const hash = createHash('sha256')
    .update(await readFile(path.join(releaseDir, name)))
    .digest('hex')
  lines.push(`${hash}  ${name}`)
}

await writeFile(path.join(releaseDir, checksumFile), `${lines.join('\n')}\n`, 'utf8')
console.log(`${checksumFile} written for ${lines.length} file(s):`)
for (const line of lines) console.log(`  ${line}`)
