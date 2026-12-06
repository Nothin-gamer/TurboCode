import type fs from 'fs'

/** File system used for TurboCode SDK.
 *
 * Compatible with `fs.promises` from the `'fs'` module.
 */
export type TurboCodeFileSystem = Pick<
  typeof fs.promises,
  'mkdir' | 'readdir' | 'readFile' | 'stat' | 'unlink' | 'writeFile'
>
