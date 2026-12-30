import test from 'node:test';
import assert from 'node:assert/strict';
import {dialogs} from '../web/dialogs.js';

class Element extends EventTarget {
  children = [];
  dataset = {};
  classList = {add() {},toggle() {}};
  style = {setProperty() {}};

  append(...children) {this.children.push(...children);}
  replaceChildren() {this.children = [];}
  querySelector() {return null;}
  setAttribute() {}
  getContext() {return {measureText:text=>({width:text.length * 100})};}
}

function shuffleButton(element) {
  if (element.textContent === 'プレイヤー順をシャッフル') return element;
  for (const child of element.children) {
    const button = shuffleButton(child);
    if (button) return button;
  }
}

test('the host can shuffle from their own player dialog and from player management',async t=>{
  const overlay = new Element(), dialog = new Element(), peek = new Element();
  const elements = {overlay,dialog,'peek-board':peek};
  const globals = {
    document:Object.assign(new EventTarget(),{
      getElementById:id=>elements[id],
      createElement:()=>new Element(),
    }),
    window:new EventTarget(),
    ResizeObserver:class {disconnect() {}},
    getComputedStyle:()=>({fontFamily:'sans-serif'}),
  };
  for (const [key,value] of Object.entries(globals)) {
    const previous = Object.getOwnPropertyDescriptor(globalThis,key);
    Object.defineProperty(globalThis,key,{value,configurable:true});
    t.after(()=>previous ? Object.defineProperty(globalThis,key,previous) : delete globalThis[key]);
  }

  const state = {
    scope:'lobby',host:'A',me:'A',playing:false,
    players:[{id:'A',online:true},{id:'B',online:true}],
  };
  const sent = [];
  const panels = dialogs(()=>state,(...args)=>{sent.push(args);return true;});
  for (const scope of ['lobby','settings','result']) {
    state.scope = scope;
    panels.open('player',{id:'A'});
    const button = shuffleButton(dialog);
    assert.ok(button,scope);
    await button.onclick();
    assert.equal(overlay.hidden,true);
    panels.open('player',{id:'B'});
    assert.equal(shuffleButton(dialog),undefined);
  }

  panels.open('player',{id:'A'});
  state.playing = true;
  panels.render();
  assert.equal(shuffleButton(dialog),undefined);
  panels.open('playerManagement');
  assert.equal(shuffleButton(dialog),undefined);

  state.playing = false;
  state.me = 'B';
  panels.open('player',{id:'B'});
  assert.equal(overlay.hidden,true);
  panels.open('playerManagement');
  assert.equal(shuffleButton(dialog),undefined);

  state.me = 'A';
  panels.open('playerManagement');
  await shuffleButton(dialog).onclick();
  assert.deepEqual(sent,Array.from({length:4},()=>['shuffle',{},undefined]));
});
