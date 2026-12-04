// Runs before the page is drawn, so a saved choice of light or dark never flashes the other first.
// The switch itself lives in src/ui/theme.ts, which reads and writes the same key.
(function () {
  try {
    var saved = window.localStorage.getItem('report-builder:theme');
    if (saved === 'light' || saved === 'dark') document.documentElement.setAttribute('data-theme', saved);
  } catch (error) {
    // Storage is blocked: the app follows the system setting.
  }
})();
