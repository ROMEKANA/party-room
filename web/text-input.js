import {trackViewport} from './layout.js';

const zoomTolerance = .01;
const fieldSelector = '[data-keyboard-field]';
const groupSelector = '[data-keyboard-group]';

export function keyboardThreshold(baseline, wasOpen) {
  return Math.max(wasOpen ? 64 : 88, baseline * (wasOpen ? .10 : .14));
}

export function keyboardVisible(view, baseline, {touch, focused, wasOpen = false} = {}) {
  if (!touch || !focused || Math.abs(view.scale - 1) > zoomTolerance) return false;
  if (view.keyboardHeight > 0) return true;
  return baseline - view.height >= keyboardThreshold(baseline,wasOpen);
}

export function keyboardBaseline(baselines, view, orientation) {
  // The visual viewport can change width while the layout viewport stays put.
  // Treat those offsets and width fluctuations as part of the same session.
  const key = view.layoutWidth + ':' + orientation;
  const baseline = Math.max(baselines.get(key) ?? 0,view.layoutHeight,view.height);
  baselines.set(key,baseline);
  return baseline;
}

export function visibleViewportBounds({width,height,offsetLeft,offsetTop,keyboardTop}) {
  const bottom = offsetTop + height;
  return {
    left:offsetLeft, width,
    bottom:keyboardTop == null ? bottom : Math.min(bottom,keyboardTop),
  };
}

export function trackTextInput() {
  const root = document.documentElement;
  const baselines = new Map();
  const virtualKeyboard = navigator.virtualKeyboard;
  const overlay = document.getElementById('overlay');
  let field, dock, dockField, lastRow, open = false, diagnostic;

  function release() {
    if (!dock) return;
    delete dockField.dataset.keyboardActive;
    delete dock.dataset.keyboardDocked;
    delete root.dataset.keyboardOpen;
    for (const name of ['left','width','bottom','height']) {
      root.style.removeProperty('--keyboard-' + name);
    }
    dock = dockField = lastRow = null;
  }

  function update(view) {
    const active = document.activeElement;
    const editing = active?.matches(fieldSelector) &&
      (active.matches('textarea') || active.type === 'text');
    field = editing ? active : null;
    const group = field?.closest(groupSelector);
    const orientation = screen.orientation?.type ?? window.orientation ?? matchMedia('(orientation: landscape)').matches;
    const zoomed = Math.abs(view.scale - 1) > zoomTolerance;
    const baseline = zoomed ? view.layoutHeight : keyboardBaseline(baselines,view,orientation);
    const keyboard = virtualKeyboard?.boundingRect;
    const wasOpen = open;
    // Geometry belongs to the viewport, including during a switch of fields.
    open = !document.hidden && keyboardVisible({...view,keyboardHeight:keyboard?.height},baseline,{
      touch:matchMedia('(any-pointer: coarse)').matches || navigator.maxTouchPoints > 0,
      focused:editing || wasOpen,wasOpen,
    });
    const blocked = document.querySelector('dialog[open]') ||
      !overlay.hidden && (!overlay.contains(group) || overlay.classList.contains('peeking'));
    const bounds = visibleViewportBounds({...view,keyboardTop:keyboard?.height > 0 ? keyboard.top : null});
    const height = bounds.bottom - view.offsetTop;
    const reason = document.hidden ? '非表示' : zoomed ? 'ズーム中' : !open ? 'キーボードを検知せず' :
      !group ? '対象欄にフォーカスなし' : blocked ? '別のダイアログを表示中' :
      field.readOnly || field.matches(':disabled') ? '入力受付外' :
      field.closest('[hidden],[inert]') || !field.getClientRects().length ? '対象欄を表示していない' :
      height <= 0 ? '可視領域なし' : 'ドック中';
    diagnostic = {...view,baseline,threshold:keyboardThreshold(baseline,wasOpen),open,reason};
    if (reason !== 'ドック中') {
      release();
      return;
    }
    if (dock !== group) release();
    dock = group;
    if (dockField !== field) {
      if (dockField) delete dockField.dataset.keyboardActive;
      dockField = field;
      dockField.dataset.keyboardActive = '';
      dock.dataset.keyboardDocked = field.matches('textarea') ? 'multiline' : 'single';
      root.dataset.keyboardOpen = dock.dataset.keyboardDocked;
    }
    root.style.setProperty('--keyboard-left',bounds.left+'px');
    root.style.setProperty('--keyboard-width',bounds.width+'px');
    root.style.setProperty('--keyboard-bottom',bounds.bottom+'px');
    root.style.setProperty('--keyboard-height',height+'px');

    // In a multiple-field form, keep the label or answer target for the
    // active field within the scroll region after switching focus.
    const row = field.closest('[data-keyboard-row]');
    const context = group.closest('[data-keyboard-context]');
    if (row && context && row !== lastRow) {
      const box = row.getBoundingClientRect();
      const clip = context.getBoundingClientRect();
      if (box.top < clip.top) context.scrollTop += box.top - clip.top;
      else if (box.bottom > clip.bottom) context.scrollTop += Math.min(box.bottom - clip.bottom,box.top - clip.top);
    }
    lastRow = row;
  }

  const refresh = trackViewport(root,update);
  document.addEventListener('focusin',refresh);
  document.addEventListener('focusout',refresh);
  document.addEventListener('visibilitychange',()=>{
    if (document.hidden) release();
  });
  // Keep focus until the real submit button's click.
  document.addEventListener('pointerdown',event=>{
    if (dock && field === document.activeElement &&
        event.target.closest?.('[data-keyboard-submit]')?.closest(groupSelector) === dock) {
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
    diagnostics:()=>diagnostic,
    end() {
      if (document.activeElement?.matches(fieldSelector)) document.activeElement.blur();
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
