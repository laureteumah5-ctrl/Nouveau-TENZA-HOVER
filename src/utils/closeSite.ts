// "Quitter le jeu": close the site. A browser only lets a script close a tab
// it opened itself (or one with no history), so when window.close() is
// ignored the page leaves for a blank page: the game is gone either way.
export function closeSite(): void {
  try {
    window.close();
  } catch {
    /* ignored */
  }
  // still here a moment later: the browser refused to close the tab
  setTimeout(() => {
    if (window.closed) return;
    try {
      window.location.replace('about:blank');
    } catch {
      document.body.innerHTML = '';
    }
  }, 150);
}
