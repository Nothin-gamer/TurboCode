// The desktop shell has no runtime dependencies: its main process only uses
// Electron's built-in modules. Returning false tells electron-builder that
// node_modules handling is already done, so it does not walk up into the
// monorepo's root node_modules and pack unrelated production packages.
module.exports = async function beforeBuild() {
  return false
}
