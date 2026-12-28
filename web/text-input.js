const zoomTolerance = .01;

export function keyboardVisible(view, baseline, {touch, focused, wasOpen = false} = {}) {
  if (!touch || !focused || Math.abs(view.scale - 1) > zoomTolerance) return false;
  if (view.keyboardHeight > 0) return true;
  const threshold = Math.max(wasOpen ? 80 : 110, baseline * (wasOpen ? .12 : .18));
  return baseline - view.height >= threshold;
}

export function visibleViewportBounds({width,height,offsetLeft,offsetTop,keyboardTop}) {
  const bottom = offsetTop + height;
  return {
    left:offsetLeft, width,
    bottom:keyboardTop == null ? bottom : Math.min(bottom,keyboardTop),
  };
}

export function trackTextInput() {
  const baselines = new Map();
  const touch = matchMedia('(any-pointer: coarse)').matches || navigator.maxTouchPoints > 0;
  const virtualKeyboard = navigator.virtualKeyboard;
  const overlay = document.getElementById('overlay');
  let frame, field, dock, dockField, open = false;

  function release() {
    if (!dock) return;
    delete dockField.dataset.keyboardActive;
    dockField = null;
    delete dock.dataset.keyboardDocked;
    for (const name of ['left','width','bottom','height','reserve']) {
      dock.style.removeProperty('--keyboard-' + name);
    }
    dock = null;
  }

  function update(view) {
    const active = document.activeElement;
    const editing = active?.matches('[data-keyboard-field]') &&
      (active.matches('textarea') || active.type === 'text');
    field = editing ? active : null;
    const group = field?.closest('[data-keyboard-group]');
    if (document.hidden || Math.abs(view.scale - 1) > zoomTolerance) {
      open = false;
      release();
      return;
    }

    // Measure each orientation and width independently. On Safari the layout
    // viewport can stay full-sized while the visible viewport shrinks.
    const orientation = screen.orientation?.type ?? window.orientation ?? matchMedia('(orientation: landscape)').matches;
    const key = Math.round(view.width) + ':' + orientation;
    const baseline = Math.max(baselines.get(key) ?? 0, view.layoutHeight, view.height);
    baselines.set(key,baseline);
    const keyboard = virtualKeyboard?.boundingRect;
    const keyboardTop = keyboard?.height > 0 ? keyboard.top : null;
    open = keyboardVisible({...view,keyboardHeight:keyboard?.height},baseline,
      {touch,focused:editing,wasOpen:open && dock === group});
    const usable = open && group && !field.readOnly && !field.matches(':disabled') &&
      !field.closest('[hidden],[inert]') && field.getClientRects().length &&
      !document.querySelector('dialog[open]') &&
      (overlay.hidden || overlay.contains(group) && !overlay.classList.contains('peeking'));
    if (!usable || dock !== group) release();
    if (!usable) return;

    const {left,width,bottom} = visibleViewportBounds({...view,keyboardTop});
    if (bottom <= view.offsetTop) {
      release();
      return;
    }
    if (!dock) {
      dock = group;
      dock.style.setProperty('--keyboard-reserve',dock.getBoundingClientRect().height + 'px');
    }
    if (dockField !== field) {
      if (dockField) delete dockField.dataset.keyboardActive;
      dockField = field;
      dockField.dataset.keyboardActive = '';
      dock.dataset.keyboardDocked = field.matches('textarea') ? 'multiline' : 'single';
    }
    dock.style.setProperty('--keyboard-left',left + 'px');
    dock.style.setProperty('--keyboard-width',width + 'px');
    dock.style.setProperty('--keyboard-bottom',bottom + 'px');
    dock.style.setProperty('--keyboard-height',bottom - view.offsetTop + 'px');
  }

  function refresh() {
    if (frame != null || !window.visualViewport) return;
    frame = requestAnimationFrame(()=>{
      frame = null;
      const {height,width,offsetLeft,offsetTop,scale} = window.visualViewport;
      update({height,width,offsetLeft,offsetTop,scale,layoutHeight:document.documentElement.clientHeight});
    });
  }

  document.addEventListener('focusin',refresh);
  document.addEventListener('focusout',refresh);
  document.addEventListener('visibilitychange',()=>{
    if (document.hidden) release();
    else refresh();
  });
  // Keep focus until the real submit button's click. A blur on pointer-down
  // can hide the keyboard and move the button before pointer-up on iOS.
  document.addEventListener('pointerdown',event=>{
    if (dock && field === document.activeElement &&
        event.target.closest('[data-keyboard-submit]')?.closest('[data-keyboard-group]') === dock) {
      event.preventDefault();
    }
  });
  virtualKeyboard?.addEventListener('geometrychange',refresh);
  const mutations = new MutationObserver(()=>{
    if (field || dock) refresh();
  });
  mutations.observe(document.body,{subtree:true,childList:true,attributes:true,
    attributeFilter:['hidden','inert','disabled','readonly','open']});
  mutations.observe(overlay,{attributes:true,attributeFilter:['class','hidden']});

  return {
    refresh,
    end() {
      if (document.activeElement?.matches('[data-keyboard-field]')) document.activeElement.blur();
      release();
    },
  };
}

export function trackComposition(input,onChange = ()=>{}) {
  let composing = false, confirmingConversion = false;
  input.addEventListener('compositionstart',()=>{
    composing = true;
    onChange(composing);
  });
  input.addEventListener('compositionend',()=>{
    composing = false;
    onChange(composing);
  });
  input.addEventListener('keydown',event=>{
    if (event.key === 'Enter' && (composing || event.isComposing || event.keyCode === 229)) {
      confirmingConversion = true;
      setTimeout(()=>{confirmingConversion = false;},0);
    }
  });
  return {
    isComposing:()=>composing,
    blocksSubmit:()=>composing || confirmingConversion,
  };
}
