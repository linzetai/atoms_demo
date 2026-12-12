export function applyTheme(theme: string) {
  try {localStorage.setItem('forma-appearance',theme)} catch { /* Storage can be unavailable in private browsing. */ }
  document.documentElement.dataset.theme = theme
  for (const tag of document.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"][data-scheme]')) {
    const scheme = tag.dataset.scheme
    tag.media = theme === 'system' ? `(prefers-color-scheme: ${scheme})` : theme === scheme ? 'all' : 'not all'
  }
}
