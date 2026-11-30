export function trackViewport(root = document.documentElement) {
  const viewport = window.visualViewport;
  if (!viewport) return;

  function update() {
    // Browser zoom must not feed back into the board's layout measurements.
    if (Math.abs(viewport.scale - 1) > .01) return;
    root.style.setProperty('--viewport',viewport.height+'px');
    root.style.setProperty('--viewport-top',viewport.offsetTop+'px');
  }
  viewport.addEventListener('resize',update);
  viewport.addEventListener('scroll',update);
  window.addEventListener('pageshow',update);
  document.addEventListener('visibilitychange',()=>{
    if (!document.hidden) update();
  });
  update();
}
