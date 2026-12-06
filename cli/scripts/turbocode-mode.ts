/**
 * The `TURBOCODE_MODE` literal a CLI build compiles in.
 *
 * `bun build --compile` freezes `process.env.TURBOCODE_MODE` into the artifact,
 * and `IS_TURBOCODE` (`cli/src/utils/constants.ts`) is `=== 'true'` on it. The
 * define used to default to 'false', so a `turbocode` binary built without the
 * variable (the `workflow_dispatch` path of `cli-release-build.yml` did exactly
 * that) compiled as the TurboCode client under the free name, and nothing
 * failed. The free artifact now refuses to build unless it is the free build.
 */
export function turbocodeModeDefine(
  binaryName: string,
  env: Record<string, string | undefined>,
): 'true' | 'false' {
  const isFree = env.TURBOCODE_MODE === 'true'
  if (binaryName === 'turbocode' && !isFree) {
    throw new Error(
      `Refusing to build turbocode with TURBOCODE_MODE=${env.TURBOCODE_MODE ?? '(unset)'}: ` +
        'it would compile as the TurboCode client. Set TURBOCODE_MODE=true.',
    )
  }
  return isFree ? 'true' : 'false'
}
