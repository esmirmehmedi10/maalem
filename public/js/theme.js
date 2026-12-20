// Runs before first paint so the page never flashes the wrong background.
(function () {
  var t;
  try { t = localStorage.getItem('theme'); } catch (e) { /* private mode */ }
  if (t !== 'light') t = 'dark';
  document.documentElement.dataset.theme = t;
  var m = document.querySelector('meta[name="theme-color"]');
  if (m) m.setAttribute('content', t === 'light' ? '#ffffff' : '#111214');
})();
