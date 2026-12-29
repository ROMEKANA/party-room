export function trackViewport(root, onUpdate) {
  const viewport = window.visualViewport;
  let frame;

  function refresh() {
    if (frame != null) return;
    frame = requestAnimationFrame(()=>{
      frame = null;
      const {clientWidth:layoutWidth,clientHeight:layoutHeight} = root;
      const {height = layoutHeight,width = layoutWidth,offsetLeft = 0,offsetTop = 0,scale = 1} = viewport ?? {};
      // Keep zoom from feeding back into the board's layout measurements.
      if (Math.abs(scale - 1) <= .01) {
        root.style.setProperty('--viewport',height+'px');
        root.style.setProperty('--viewport-top',offsetTop+'px');
      }
      onUpdate({height,width,offsetLeft,offsetTop,scale,layoutWidth,layoutHeight,scrollY:window.scrollY});
    });
  }

  viewport?.addEventListener('resize',refresh);
  viewport?.addEventListener('scroll',refresh);
  window.addEventListener('pageshow',refresh);
  window.addEventListener('resize',refresh);
  window.addEventListener('scroll',refresh,{passive:true});
  document.addEventListener('visibilitychange',refresh);
  refresh();
  return refresh;
}
