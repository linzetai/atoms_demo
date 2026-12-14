export const maxProjectBytes = 8 * 1024 * 1024
export const maxProjectFiles = 200
export const maxSourceBytes = 192 * 1024
export const maxAssetBytes = 4 * 1024 * 1024

// Shared by the file picker and the server. Paths are always relative to a version.
const excluded = /^(?:node_modules|__MACOSX|coverage|\.git|\.svn|\.hg|\.idea|\.vscode|\.next|\.nuxt|\.cache)$/i
const reserved = /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i
const configFile = /^(?:(?:vite|postcss|tailwind|webpack|eslint|prettier|babel|rollup|next)\.config\..+|(?:tsconfig|jsconfig)(?:\..*)?\.json|package(?:-lock)?\.json|.*(?:credentials|secrets?|private[-_]?key).*\.json)$/i
const asset = /\.(?:png|jpe?g|gif|webp|avif|ico|woff2?|ttf|otf)$/i
const source = /\.(?:html|js|jsx|mjs|cjs|md|ts|tsx|json|css|svg|txt|csv|webmanifest)$/i

/** @param {string} path */
export function validPath(path) {
  return typeof path === 'string' && path.length > 0 && path.length <= 180 &&
    !path.includes('..') && path.split('/').every(part =>
      /^[\p{L}\p{M}\p{N}_@+()-][\p{L}\p{M}\p{N} _@.+()-]*$/u.test(part) &&
      !/[ .]$/.test(part) && !reserved.test(part) && !excluded.test(part))
}

/** @param {string} path */
export function projectFileKind(path) {
  if (!validPath(path)) return null
  const name = path.split('/').at(-1)
  if (/^(?:(?:frontend|client|server|backend)\/)?package(?:-lock)?\.json$/.test(path)) return 'source'
  if (path === 'forma-export.json') return null
  if (configFile.test(name) || /(?:^|\/)(?:dist|build|out)\//i.test(path)) return null
  if (asset.test(name)) return 'asset'
  return source.test(name) ? 'source' : null
}
