// Android only: runs inside the website's 3D view, before the site's own script. Hides the site's header, and when the
// site offers "open in Chrome" for AR (web views can't do it) passes that link to the app instead.
export const PAGE_SCRIPT = `(() => {
  if (location.host !== 'print-showcase.drakey.co.uk' || window.DrakeyApp) return;
  window.DrakeyApp = 1;
  const css = '.top,.site-foot,.trust-strip,.phonebar,.intro-bar{display:none!important}'
    + '@media (max-width:900px){.view.full .stage{height:100dvh!important}}';
  const start = () => {
    const st = document.createElement('style');
    st.textContent = css;
    document.head.appendChild(st);
    new MutationObserver(() => {
      const go = document.querySelector('.ar-scrim a.ar-go[href^="intent:"]');
      const m = go && go.href.match(/^intent:\\/\\/([^#]+)#Intent/);
      if (!m) return;
      const x = go.closest('.ar-scrim').querySelector('.ar-x');
      if (x) x.click();
      window.ReactNativeWebView.postMessage(JSON.stringify({ t: 'chrome-ar', url: 'https://' + m[1] }));
    }).observe(document.body, { childList: true, subtree: true });
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
})(); true;`;
