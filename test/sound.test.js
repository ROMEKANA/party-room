import assert from 'node:assert/strict';
import {test} from 'node:test';

let moduleId = 0;

async function setup({storage = new Map(),AudioContext} = {}) {
  const document = Object.assign(new EventTarget(),{hidden:false});
  const window = Object.assign(new EventTarget(),{AudioContext});
  globalThis.document = document;
  globalThis.window = window;
  globalThis.localStorage = {
    getItem:key=>storage.get(key),
    setItem:(key,value)=>storage.set(key,value),
  };
  const sound = await import('../web/sound.js?test='+moduleId++);
  return {document,window,sound};
}

function fakeAudio(initialState = 'running') {
  const started = [],disconnected = [];
  const audio = {
    state:initialState,currentTime:0,destination:{},
    createOscillator() {
      return {
        frequency:{},
        connect(){},
        start(){started.push(this.frequency.value);},
        stop(){},
        disconnect(){disconnected.push(this.frequency.value);},
      };
    },
    createGain() {
      return {gain:{setValueAtTime(){},linearRampToValueAtTime(){},exponentialRampToValueAtTime(){}},connect(){}};
    },
  };
  return {audio,started,disconnected,AudioContext:class {constructor(){return audio;}}};
}

test('効果音は既定でオン、オフは同じブラウザーに保存され、別ブラウザーと不正値は既定に戻る',async()=>{
  const storage = new Map();
  let {sound} = await setup({storage});
  assert.equal(sound.soundEnabled(),true);
  sound.setSoundEnabled(false);
  ({sound} = await setup({storage}));
  assert.equal(sound.soundEnabled(),false);
  for (const key of storage.keys()) storage.set(key,'invalid');
  assert.equal((await setup({storage})).sound.soundEnabled(),true);
  assert.equal((await setup()).sound.soundEnabled(),true);
  const blocked = {get(){throw new Error('blocked');},set(){throw new Error('blocked');}};
  ({sound} = await setup({storage:blocked}));
  assert.equal(sound.soundEnabled(),true);
  assert.doesNotThrow(()=>sound.setSoundEnabled(false));
  assert.equal(sound.soundEnabled(),false);
});

test('各操作の音を区別し、連打は前の音を停止し、ミュート中は鳴らさない',async()=>{
  const {AudioContext,started,disconnected} = fakeAudio();
  const {sound} = await setup({AudioContext});
  sound.playSound('unknown');
  sound.playSound('deselect',false);
  assert.deepEqual(started,[]);
  sound.playSound('select');
  sound.playSound('confirm');
  sound.playSound('deselect',false);
  sound.playSound('open');
  sound.playSound('close');
  assert.deepEqual(started,[740,523,784,440,587,880,587,392]);
  assert.deepEqual(disconnected,[740,523,784,440,587,880]);
  sound.setSoundEnabled(false);
  sound.playSound('select');
  assert.deepEqual(disconnected,started);
  assert.equal(started.length,8);
});

test('操作中に音声を再開し、受理後の音は再送・バックグラウンド復帰・他の操作で重複しない',async()=>{
  const {audio,AudioContext,started} = fakeAudio('suspended');
  let resumes = 0;
  audio.resume = async ()=>{
    resumes++;
    audio.state = 'running';
  };
  const {sound,document,window} = await setup({AudioContext});
  const confirm = sound.prepareSound('confirm');
  assert.equal(resumes,1);
  assert.deepEqual(started,[]);
  confirm();
  confirm();
  assert.deepEqual(started,[523,784]);
  const older = sound.prepareSound('confirm');
  sound.playSound('select');
  older();
  const background = sound.prepareSound('confirm');
  document.hidden = true;
  document.dispatchEvent(new Event('visibilitychange'));
  document.hidden = false;
  window.dispatchEvent(new Event('pageshow'));
  background();
  assert.deepEqual(started,[523,784,740]);
});

test('再開を拒否された場合や音声APIが使えない場合も操作を続けられる',async()=>{
  const {audio,AudioContext,started} = fakeAudio('interrupted');
  audio.resume = async ()=>{throw new Error('blocked');};
  let {sound} = await setup({AudioContext});
  assert.doesNotThrow(()=>sound.playSound('select'));
  await Promise.resolve();
  assert.deepEqual(started,[]);
  ({sound} = await setup({AudioContext:class {constructor(){throw new Error('unavailable');}}}));
  assert.doesNotThrow(()=>sound.playSound('open'));
  ({sound} = await setup());
  assert.doesNotThrow(()=>sound.playSound('open'));
});

test('a result takes priority over local taps and is stopped on screen change',async()=>{
  const {AudioContext,started,disconnected} = fakeAudio();
  const {sound} = await setup({AudioContext});
  const slowReply = sound.prepareSound('confirm');
  sound.playSound('finish',false,sound.RESULT_SOUND);
  sound.playSound('select');
  slowReply();
  assert.deepEqual(started,[523,659,784,1047]);
  sound.discardSounds();
  assert.deepEqual(disconnected,started);
  sound.playSound('select');
  assert.equal(started.at(-1),740);
});
