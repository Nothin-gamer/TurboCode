import { gzip } from 'node:zlib'

/**
 * zlib's async whole-buffer gzip, sized to finish in one pass.
 *
 * Node's and Bun's `gzip` emit output in `chunkSize` pieces (16 KB by default),
 * and every piece is a separate trip through the thread pool and event loop.
 * Sizing the output to the input turns a large body into one trip instead of
 * dozens.
 */
const MIN_CHUNK_BYTES = 16 * 1024
/** A larger output takes a few trips rather than one huge allocation. */
const MAX_CHUNK_BYTES = 16 * 1024 * 1024

function chunkSize(expectedBytes: number): number {
  return Math.min(
    Math.max(Math.ceil(expectedBytes), MIN_CHUNK_BYTES),
    MAX_CHUNK_BYTES,
  )
}

/**
 * A one-piece result is a view of that piece, so one that fills little of it
 * is copied out: a piece sized to a wrong guess is never held past the call.
 */
function exact(result: Buffer<ArrayBuffer>): Buffer<ArrayBuffer> {
  return result.buffer.byteLength > 2 * result.byteLength + MIN_CHUNK_BYTES
    ? Buffer.from(result)
    : result
}

/**
 * `gzip` in one pass: compressed JSON is smaller than its input, and bytes
 * that do not compress grow by a few bytes per 16 KB block, which the margin
 * covers.
 */
export function gzipOnePass(
  input: Uint8Array,
  options: { level: number },
): Promise<Buffer<ArrayBuffer>> {
  return new Promise((resolve, reject) => {
    gzip(
      input,
      {
        level: options.level,
        chunkSize: chunkSize(input.byteLength + 1024),
      },
      (error, result) => {
        if (error) reject(error)
        else resolve(exact(result))
      },
    )
  })
}
