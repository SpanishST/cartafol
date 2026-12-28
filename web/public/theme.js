// Loaded before the page: the chosen theme applies without a flash of the other colour.
// A separate file, because the server's security policy refuses scripts written in the page.
(() => {
  const root = document.documentElement, bars = [...document.querySelectorAll('meta[name=theme-color]')], original = bars.map((m) => m.content);
  window.applyTheme = (choice) => {
    const fixed = choice === 'light' || choice === 'dark';
    if (fixed) root.dataset.theme = choice; else delete root.dataset.theme;
    bars.forEach((m, i) => { m.content = fixed ? original[choice === 'light' ? 0 : 1] : original[i]; });
  };
  let choice = null;
  try { choice = localStorage.getItem('cartafol.theme'); } catch { /* storage refused: the device decides */ }
  window.applyTheme(choice);
  // A choice made in another tab applies here too.
  addEventListener('storage', (e) => { if (e.key === 'cartafol.theme') window.applyTheme(e.newValue); });
})();
