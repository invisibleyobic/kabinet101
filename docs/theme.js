// Apply the saved theme before the first paint. Share links can override it.
  (() => {
    let theme = new URLSearchParams(location.search).get('theme');
    if (!['dark', 'light'].includes(theme)) {
      try { theme = localStorage.getItem('k101-theme'); } catch {}
    }
    if (theme === 'light') {
      document.documentElement.dataset.theme = 'light';
      document.querySelector('meta[name="theme-color"]').content = '#f6f4ef';
    }
  })();
