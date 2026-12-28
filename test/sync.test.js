import assert from 'node:assert/strict';
import test from 'node:test';
import {connect,storedAvatarId} from '../web/sync.js';
import {VERSION} from '../web/version.js';

test('an update waits for the final result, reloads once and rejoins by name',async t=>{
  const timer = new Map();
  const scheduled = callback => {
    const id = Symbol();
    timer.set(id,callback);
    return id;
  };
  const storage = () => {
    const values = new Map();
    return {getItem:key=>values.get(key),setItem:(key,value)=>values.set(key,value),removeItem:key=>values.delete(key)};
  };
  const local = storage(), session = storage();
  session.setItem('tier-studio-session','old-session');
  const href = new URL('https://party.example/');
  let navigated;
  let now = 0, playing = true;
  const nextVersion = VERSION.replace(/\d+$/, patch=>String(Number(patch)+1));
  let published = nextVersion;
  const calls = [], updates = [];
  const browser = {
    sessionStorage:session,localStorage:local,document:{hidden:false,addEventListener(){}},
    window:{addEventListener(){}},location:{href,replace:url=>{navigated=url;}},
    setTimeout:scheduled,clearTimeout:id=>timer.delete(id),
    fetch:async(url,options)=>{
      calls.push([url,options]);
      return Response.json({revision:++now,at:now,version:published,online:'1',
        state:{playing,me:'ホスト',players:[{id:'ホスト',avatarId:'ghost'}]},...(url==='/api/join'?{token:'new-session'}:{})});
    },
  };
  for (const [key,value] of Object.entries(browser)) {
    const before = Object.getOwnPropertyDescriptor(globalThis,key);
    Object.defineProperty(globalThis,key,{configurable:true,writable:true,value});
    t.after(()=>before ? Object.defineProperty(globalThis,key,before) : delete globalThis[key]);
  }
  const sync = connect(()=>{},()=>{},()=>{},version=>updates.push(version));
  await Promise.resolve();
  const poll = async()=>{
    const [id,callback] = timer.entries().next().value;
    timer.delete(id);
    await callback();
  };
  await poll();
  assert.equal(updates.at(-1),null);
  playing = false;
  await poll();
  assert.equal(updates.at(-1),nextVersion);
  assert.equal(await sync.send('start'),false);
  sync.refresh(nextVersion);
  assert.ok(navigated.searchParams.get('version').startsWith(nextVersion+'-'));
  assert.deepEqual(JSON.parse(session.getItem('party-room-refresh')),{version:nextVersion,name:'ホスト'});
  assert.equal(calls.every(([url])=>url==='/api/state'),true);
  assert.equal(calls[0][1].headers['X-App-Version'],VERSION);

  // A newly loaded build handles the stored resume marker and needs no room leave.
  session.setItem('party-room-refresh',JSON.stringify({version:VERSION,name:'ホスト'}));
  timer.clear();
  published = VERSION;
  let resumed;
  connect(state=>{resumed=state.me;},()=>{},()=>{},()=>{});
  for (let i=0;i<20 && !resumed;i++) await Promise.resolve();
  const [url,options] = calls.at(-1);
  assert.equal(url,'/api/join');
  assert.deepEqual(JSON.parse(options.body),{name:'ホスト'});
  assert.equal(resumed,'ホスト');
  assert.equal(storedAvatarId(),'ghost');
  assert.equal(local.getItem('tier-studio-name'),'ホスト');
  assert.equal(session.getItem('tier-studio-session'),'new-session');
  assert.equal(session.getItem('party-room-refresh'),undefined);
});

test('synchronization suppresses audio until the first current response after entering or resuming',async t=>{
  const timers = new Map();
  const document = Object.assign(new EventTarget(),{hidden:false});
  const window = new EventTarget();
  const eligible = [];
  let revision = 0, fail = false, waiting;
  const browser = {
    document,window,
    sessionStorage:{getItem:key=>key === 'tier-studio-session' ? 'test-session' : null},
    localStorage:{getItem(){throw new Error('storage unavailable');}},
    setTimeout:callback=>{const key = Symbol(); timers.set(key,callback); return key;},
    clearTimeout:key=>timers.delete(key),
    fetch:async()=>{
      if (fail) throw new Error('offline');
      if (waiting) await waiting;
      revision++;
      return Response.json({revision,at:revision,version:VERSION,online:'1',
        state:{game:'tier',playing:true,round:{id:'match',version:revision}}});
    },
  };
  for (const [key,value] of Object.entries(browser)) {
    const before = Object.getOwnPropertyDescriptor(globalThis,key);
    Object.defineProperty(globalThis,key,{configurable:true,writable:true,value});
    t.after(()=>before ? Object.defineProperty(globalThis,key,before) : delete globalThis[key]);
  }
  connect((next,previous,fresh)=>eligible.push(fresh),()=>{},()=>{},()=>{});
  await Promise.resolve();
  const poll = ()=>{
    const [key,callback] = timers.entries().next().value;
    timers.delete(key);
    return callback();
  };
  await poll();
  await poll();
  fail = true;
  await poll();
  fail = false;
  await poll();
  await poll();
  let complete;
  waiting = new Promise(resolve=>{complete = resolve;});
  const oldPoll = poll();
  document.hidden = true;
  document.dispatchEvent(new Event('visibilitychange'));
  document.hidden = false;
  document.dispatchEvent(new Event('visibilitychange'));
  complete();
  waiting = null;
  await oldPoll;
  await poll();
  await poll();
  assert.deepEqual(eligible,[false,true,false,true,false,false,true]);
});

test('same-name recovery tries another registered credential only for a protected seat',async t=>{
  const storage = new Map([
    ['party-room-wolf-recovery:名前',JSON.stringify({round:'previous-game',key:'wolf-key'})],
    ['party-room-unanimous-recovery:名前',JSON.stringify({round:'current-game',key:'unanimous-key'})],
  ]);
  const attempts = [];
  const localStorage = {getItem:key=>storage.get(key),setItem:(key,value)=>storage.set(key,value)};
  let rejection = 'protectedSeat';
  const browser = {
    localStorage,sessionStorage:{getItem:()=>null,setItem(){}},
    document:{hidden:false,addEventListener(){}},window:{addEventListener(){}},
    setTimeout:()=>0,clearTimeout(){},
    fetch:async(path,{headers})=>{
      assert.equal(path,'/api/join');
      attempts.push(headers.Authorization);
      if (headers.Authorization === 'Bearer wolf-key') return Response.json({error:'rejected',code:rejection},{status:403});
      return Response.json({revision:1,at:0,token:'new-key',version:VERSION,state:{
        me:'名前',game:'unanimous-game',round:{id:'current-game',participant:true},
      }});
    },
  };
  for (const [key,value] of Object.entries(browser)) {
    const before = Object.getOwnPropertyDescriptor(globalThis,key);
    Object.defineProperty(globalThis,key,{configurable:true,writable:true,value});
    t.after(()=>before ? Object.defineProperty(globalThis,key,before) : delete globalThis[key]);
  }
  const sync = connect(()=>{},()=>{},()=>{},()=>{});
  await sync.join('名前');
  assert.deepEqual(attempts,['Bearer wolf-key','Bearer unanimous-key']);
  rejection = 'full';
  attempts.length = 0;
  await assert.rejects(sync.join('名前'),{code:'full'});
  assert.deepEqual(attempts,['Bearer wolf-key']);
});
