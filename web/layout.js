export function trackViewport(root = document.documentElement, onUpdate = ()=>{}) {
  const viewport = window.visualViewport;
  if (!viewport) return;

  function update() {
    onUpdate();
    // Browser zoom must not feed back into the board's layout measurements.
    if (Math.abs(viewport.scale - 1) > .01) return;
    root.style.setProperty('--viewport',viewport.height+'px');
    root.style.setProperty('--viewport-top',viewport.offsetTop+'px');
  }
  viewport.addEventListener('resize',update);
  viewport.addEventListener('scroll',update);
  window.addEventListener('pageshow',update);
  window.addEventListener('resize',update);
  window.addEventListener('scroll',update,{passive:true});
  document.addEventListener('visibilitychange',()=>{
    if (!document.hidden) update();
  });
  update();
}
