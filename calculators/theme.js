// Applies the saved YatraFlow theme before first paint, and wires the header
// theme button. The app uses the same storage key, so the choice is shared.
(function () {
  var KEY = 'yatraflow_theme'
  var root = document.documentElement
  try {
    var saved = localStorage.getItem(KEY)
    if (saved === 'dark' || saved === 'light') root.dataset.theme = saved
  } catch (e) { /* storage blocked: the OS preference applies */ }
  function isDark() {
    if (root.dataset.theme === 'dark') return true
    if (root.dataset.theme === 'light') return false
    return matchMedia('(prefers-color-scheme: dark)').matches
  }
  function sync(btn) {
    var dark = isDark()
    btn.setAttribute('aria-pressed', String(dark))
    btn.setAttribute('aria-label', dark ? 'Switch to light mode' : 'Switch to dark mode')
    document.querySelectorAll('meta[name="theme-color"]').forEach(function (m) {
      m.setAttribute('content', dark ? '#0C1420' : '#FAF7F2')
    })
  }
  document.addEventListener('DOMContentLoaded', function () {
    var btn = document.querySelector('[data-theme-toggle]')
    if (!btn) return
    sync(btn)
    btn.addEventListener('click', function () {
      var next = isDark() ? 'light' : 'dark'
      root.dataset.theme = next
      try { localStorage.setItem(KEY, next) } catch (e) { /* not saved */ }
      sync(btn)
    })
  })
})()
