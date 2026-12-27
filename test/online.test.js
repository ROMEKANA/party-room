import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync,readdirSync} from 'node:fs';
import worker from '../dist/server/index.js';
import {releaseEntries} from '../web/release-data.js';
import {VERSION} from '../web/version.js';
import {PLAYER_AVATARS} from '../web/player-profile.js';
import {BATTLE,JOB_BATTLE,FOUR,BLACK_WHITE_WAR,NUMBER_CLASH,WEREWOLF,MEMORY_BATTLE,ADVANCED_MEMORY_BATTLE,HINT_GAME,GAMES,GAME_IDS} from '../web/games.js';
import {TURN_GRACE_DEFAULTS} from '../web/time-settings.js';
import {api} from '../server/api.js';
import {shuffle} from '../server/draw.js';

function harness() {
  const sqlite = new DatabaseSync(':memory:');
  const directory = new URL('../drizzle/',import.meta.url);
  for (const file of readdirSync(directory).filter(name => name.endsWith('.sql')).sort()) {
    sqlite.exec(readFileSync(new URL(file,directory),'utf8'));
  }
  const db = {
    async batch(queries) {
      sqlite.exec('BEGIN');
      try {
        const results = queries.map(query => query.execute());
        sqlite.exec('COMMIT');
        return results;
      } catch (error) {
        sqlite.exec('ROLLBACK');
        throw error;
      }
    },
    prepare(sql) {
      const statement = sqlite.prepare(sql);
      const query = args => {
        const execute = () => ({meta:statement.run(...args)});
        return {
          execute,
          async first() {return statement.get(...args) ?? null;},
          async all() {return {results:statement.all(...args)};},
          async run() {return execute();},
        };
      };
      return {...query([]),bind:(...args)=>query(args)};
    },
  };
  let now = 100;
  const req = async (route, payload, token, headers = {}) => {
    const request = new Request('https://tier.test/api/'+route,{
      method:payload?'POST':'GET',body:payload?JSON.stringify(payload):undefined,
      headers:{'X-App-Version':VERSION,...(token?{Authorization:'Bearer '+token}:{}),...headers},
    });
    const response = await api(request,db,now);
    return {...await response.json(),status:response.status};
  };
  async function join(name,avatarId = 'cat',previousToken) {
    const result = await req('join',{name,avatarId},previousToken);
    if (!result.token) return result;
    const {token} = result;
    const get = ()=>req('state',null,token);
    const history = id=>req(id ? 'history/'+id : 'history',null,token);
    const send = async (type,fields={},base) => {
      const s = (await get()).state;
      const r = base === undefined ? s?.round : base;
      return req('action',{id:crypto.randomUUID(),game:s?.game,scope:s?.scope,round:r?.id??null,version:r?.version??0,type,...(r?.draftRevision != null ? {draftRevision:r.draftRevision} : {}),...fields},token);
    };
    return {name,token,get,history,send,state:async()=>(await get()).state};
  }
  const raw = () => JSON.parse(sqlite.prepare('SELECT state FROM room').get().state);
  return {join,raw,req,sqlite,advance:ms=>{now+=ms;},db};
}

test('Worker artifact serves UI, stores game in database binding and isolates public asset paths',async()=>{
  const h=harness();
  const base='https://tier.test';
  const html = await (await worker.fetch(new Request(base),{DB:h.db})).text();
  assert.match(html,/いつでもパーティールーム/);
  assert.match(html,/href="\.\/advanced-memory-art\.css"/);
  const art = await worker.fetch(new Request(base+'/advanced-memory-art.css'));
  assert.equal(art.status,200);
  assert.match(await art.text(),/\.advanced-memory-art\{background:radial-gradient/);
  assert.equal((await worker.fetch(new Request(base+'/server/room.js'),{DB:h.db})).status,404);
  const r=await worker.fetch(new Request(base+'/api/join',{method:'POST',headers:{'X-App-Version':VERSION},body:'{"name":"Worker"}'}),{DB:h.db});
  assert.equal(r.status,200);
  assert.equal(h.raw().host,'Worker');
});

test('the packaged Worker serves ten independently addressable square avatar images',async()=>{
  for (const id of Object.keys(PLAYER_AVATARS)) {
    const response = await worker.fetch(new Request('https://tier.test/player-'+id+'.png'));
    assert.equal(response.status,200);
    assert.equal(response.headers.get('Content-Type'),'image/png');
    const png = Buffer.from(await response.arrayBuffer());
    assert.equal(png.toString('ascii',12,16),'IHDR');
    assert.equal(png.readUInt32BE(16),192);
    assert.equal(png.readUInt32BE(20),192);
    assert.equal(png[25],6);
  }
});

test('Worker serves the home screen name and correctly sized installation icons',async()=>{
  const get = path => worker.fetch(new Request(new URL(path,'https://tier.test')));
  const html = await (await get('/')).text();
  assert.match(html,/<title>いつでもパーティールーム<\/title>/);
  assert.match(html,/<meta name="application-name" content="いつパ">/);
  assert.match(html,/<meta name="apple-mobile-web-app-title" content="いつパ">/);
  const [,manifestPath] = html.match(/<link rel="manifest" href="([^"]+)">/);
  const [,applePath] = html.match(/<link rel="apple-touch-icon" href="([^"]+)" sizes="180x180">/);
  const [,faviconPath] = html.match(/<link rel="icon" href="([^"]+)" type="image\/png" sizes="32x32">/);
  const response = await get(manifestPath);
  assert.equal(response.headers.get('Content-Type'),'application/manifest+json; charset=utf-8');
  const manifest = await response.json();
  assert.equal(manifest.name,'いつパ');
  assert.equal(manifest.short_name,'いつパ');
  assert.equal(manifest.start_url,'/');
  assert.equal(manifest.display ?? 'browser','browser');
  assert.deepEqual(manifest.icons.map(({sizes,purpose})=>[sizes,purpose]),[
    ['192x192','any'],['512x512','any'],['512x512','maskable'],
  ]);

  for (const {src,sizes} of [...manifest.icons,{src:applePath,sizes:'180x180'},{src:faviconPath,sizes:'32x32'}]) {
    const icon = await get(src);
    assert.equal(icon.status,200);
    assert.equal(icon.headers.get('Content-Type'),'image/png');
    assert.equal(icon.headers.get('Cache-Control'),'no-store');
    const bytes = Buffer.from(await icon.arrayBuffer());
    assert.deepEqual(bytes,readFileSync(new URL(src,new URL('../web/',import.meta.url))));
    assert.equal(bytes.subarray(0,8).toString('hex'),'89504e470d0a1a0a');
    assert.equal(`${bytes.readUInt32BE(16)}x${bytes.readUInt32BE(20)}`,sizes);
  }
});

test('capacity, same-name takeover, persistence, host grace, manual transfer and kick',async()=>{
  const h=harness();
  const ps=await Promise.all(Array.from({length:10},(_,i)=>h.join('p'+i)));
  assert.ok(ps.every(p=>p.token));
  const order=h.raw().players.map(p=>p.id);
  const current=ps.find(p=>p.name===order[0]);
  assert.equal((await h.join('overflow')).code,'full');
  const newHost=await h.join(' '+current.name+' ');
  assert.equal((await current.get()).status,401);
  assert.equal((await newHost.state()).host,current.name);
  const successor=ps.find(p=>p.name===order[1]);
  h.advance(12_000);
  await successor.get();
  h.advance(12_000);
  assert.equal((await successor.state()).host,current.name);
  h.advance(22_000);
  assert.equal((await successor.state()).host,successor.name);
  const other=await h.join('other');
  assert.equal((await successor.send('transfer',{player:other.name})).status,200);
  assert.equal((await other.send('kick',{player:successor.name})).status,200);
  assert.equal((await successor.get()).status,401);
  const returned=await h.join(successor.name);
  assert.ok(returned.token);
  await other.send('leave');
  assert.equal((await returned.state()).host,returned.name);
});

async function round(mode,extra={}) {
  const h=harness();
  const host=await h.join('host'), b=await h.join('b'), c=await h.join('c');
  const players={host,b,c};
  await host.send('choose',{choice:'tier'});
  const set=await host.send('settings',{settings:{mode,difficulty:'easy',cardsPerPlayer:2,...extra}});
  assert.equal(set.status,200);
  assert.equal((await b.send('settings',{settings:{mode:1}})).status,409);
  assert.equal((await host.send('start')).status,200);
  const r=(await host.state()).round;
  return {h,host,b,c,players,parent:players[r.parent],setter:players[r.setter],topic:'公開制御の確認用お題'};
}
test('mode 2 perfect and accuracy through independent HTTP sessions',async()=>{
  for (const mode2Rule of ['perfect','accuracy']) {
    const {h,host,players,parent,setter,topic}=await round(2,{mode2Rule,mode2Attempts:2,mode2Target:100});
    const initial = 2;
    const start = (await parent.state()).round;
    assert.deepEqual([start.lives,start.initialLives],[initial,initial]);
    await setter.send('topic',{source:'custom',word:topic});
    let seq=0;
    for (const child of Object.values(players).filter(p=>p!==parent)) {
      for (let i=0;i<2;i++) {
        const {input}= (await child.state()).round;
        assert.ok(input.tier);
        assert.equal((await child.send('word',{card:input.id,word:'card'+seq++})).status,200);
        if (seq<4) assert.deepEqual((await parent.state()).round.cards,[]);
      }
    }
    assert.equal((await parent.send('submit')).status,409);
    const child=Object.values(players).find(p=>p!==parent);
    let r=(await parent.state()).round;
    const first=r.current.id;
    assert.equal((await child.send('place',{card:first,tier:'A'})).status,409);
    await parent.send('place',{card:first,tier:'A'});
    r=(await child.state()).round;
    const deferred=r.current.id;
    assert.equal(r.cards.find(c=>c.id===first).placed,'A');
    assert.ok(r.cards.every(c=>!Object.hasOwn(c,'answer')));
    await parent.send('select',{card:first});
    assert.equal((await parent.state()).round.current.id,first);
    const replaced=await h.join(parent.name);
    assert.equal((await parent.get()).status,401);
    assert.equal((await replaced.state()).round.current.id,first);
    assert.equal(h.raw().round.queue.at(-1),deferred);
    const cards = h.raw().round.cards;
    const repeated = cards.find(card=>cards.filter(other=>other.answer===card.answer).length>1);
    for (const id of [...h.raw().round.queue]) {
      const answer=cards.find(c=>c.id===id).answer;
      const tier=id===repeated.id ? ['A','B','C'].find(t=>t!==answer) : answer;
      await replaced.send('place',{card:id,tier});
    }
    const firstSubmission = (await replaced.state()).round;
    const submissions = await Promise.all([replaced.send('submit',{},firstSubmission),
      replaced.send('submit',{},firstSubmission)]);
    assert.deepEqual(submissions.map(response=>response.status).sort(),[200,409]);
    let activeHost=parent===host?replaced:host;
    r=(await child.state()).round;
    assert.equal(r.phase,'attemptResult');
    assert.equal(r.feedback.score,3);
    assert.equal(r.attempts,1);
    assert.deepEqual([r.lives,r.initialLives],[1,2]);
    assert.deepEqual((await activeHost.history()).record,[]);
    assert.ok(r.cards.every(c=>!Object.hasOwn(c,'answer')));
    if (mode2Rule==='accuracy') {
      assert.equal(r.target,100);
      assert.deepEqual(r.cards.filter(c=>c.correct===false).map(c=>c.id),[repeated.id]);
    }
    const resumed = await h.join(replaced.name);
    assert.equal((await replaced.get()).status,401);
    assert.deepEqual((await resumed.state()).round.feedback,r.feedback);
    if (activeHost===replaced) activeHost = resumed;
    await activeHost.send('next');
    for (const card of h.raw().round.cards) {
      await resumed.send('select',{card:card.id});
      await resumed.send('place',{card:card.id,tier:card.answer});
    }
    await resumed.send('submit');
    if (mode2Rule==='perfect') await activeHost.send('next');
    r=(await resumed.state()).round;
    assert.equal(r.phase,'result');
    assert.equal(r.result.win,true);
    assert.ok(r.cards.every(c=>c.answer===c.placed));
    assert.deepEqual([r.lives,r.initialLives],[1,initial]);
    const saved = (await activeHost.history(r.id)).record.result;
    assert.deepEqual([saved.lives,saved.initialLives],[1,initial]);
    assert.equal((await activeHost.send('lobby')).status,200);
  }
});
test('mode 2 defaults to accuracy and stops after all configured attempts fail',async()=>{
  const {h,host,parent,players,setter,topic} = await round(2,{mode2Attempts:2});
  assert.equal((await host.state()).settings.mode2Rule,'accuracy');
  await setter.send('topic',{source:'custom',word:topic});
  for (const player of Object.values(players).filter(p=>p!==parent)) {
    for (let i=0;i<2;i++) {
      const {input} = (await player.state()).round;
      await player.send('word',{card:input.id,word:player.name+i});
    }
  }
  const tiers = ['A','B','C'];
  for (const id of h.raw().round.queue) {
    const {answer} = h.raw().round.cards.find(card=>card.id===id);
    await parent.send('place',{card:id,tier:tiers[(tiers.indexOf(answer)+1)%tiers.length]});
  }
  assert.equal((await parent.send('submit')).status,200);
  assert.deepEqual((await host.history()).record,[]);
  await host.send('next');
  assert.equal((await parent.send('submit')).status,200);
  const final = (await host.state()).round;
  assert.deepEqual([final.phase,final.result.win,final.attempts,final.lives,final.target],['result',false,2,0,70]);
  const record = (await host.history(final.id)).record;
  assert.deepEqual([record.result.attempts,record.result.correctCount,record.result.lives],[2,0,0]);
});

test('mode 1 only asks the writer to confirm their turn and accepts one concurrent proposal',async()=>{
  for (const mode1ConfirmTurn of [false,true]) {
    const {host,players,setter,topic} = await round(1,{mode1ConfirmTurn});
    assert.equal((await host.state()).settings.mode1ConfirmTurn,mode1ConfirmTurn);
    await setter.send('topic',{source:'custom',word:topic});
    const writer = players[(await host.state()).round.turn];
    const others = Object.values(players).filter(player=>player!==writer);
    const {input,confirmTurn} = (await writer.state()).round;
    assert.equal(confirmTurn,mode1ConfirmTurn || undefined);
    for (const other of others) {
      const {round} = await other.state();
      assert.equal(round.input,null);
      assert.equal(round.confirmTurn,undefined);
    }
    await writer.send('word',{card:input.id,word:'提案のテスト'});
    const base = (await host.state()).round;
    const proposals = await Promise.all(others.map((player,i)=>
      player.send('propose',{card:input.id,tier:['A','B'][i]},base)));
    assert.deepEqual(proposals.map(result=>result.status).sort(),[200,409]);
    const roundAfter = (await host.state()).round;
    assert.equal(roundAfter.phase,'vote');
    assert.equal(roundAfter.version,base.version+1);
    assert.equal(roundAfter.proposal.tier,proposals.find(result=>result.status===200).state.round.proposal.tier);
  }
});

test('mode 3 hides topics and authors until results, with incremental placement and fallback judge',async()=>{
  const {h,host,players,parent,setter,topic}=await round(3);
  const watcher=await h.join('watcher');
  assert.equal((await watcher.state()).players.find(p=>p.id===watcher.name).spectator,true);
  assert.equal(Object.hasOwn((await parent.state()).round,'candidate'),false);
  await setter.send('topic',{source:'custom',word:topic});
  for (const p of [parent,watcher]) {
    assert.equal(JSON.stringify(await p.state()).includes(topic),false);
  }
  let count=0;
  for (const child of Object.values(players).filter(p=>p!==parent)) {
    for (let i=0;i<2;i++) {
      const {input}=(await child.state()).round;
      assert.equal((await child.send('word',{card:input.id,word:'clue'+(++count)})).status,200);
      const r=(await parent.state()).round;
      assert.equal(r.cards.length,count);
      assert.equal(r.cards.find(c=>c.id===input.id).placed,input.tier);
      assert.ok(r.cards.every(c=>!Object.hasOwn(c,'owner')));
      const parentState=await parent.state();
      assert.ok(parentState.players.every(p=>p.mark===null));
      for (const tier of parentState.tiers) {
        const words = r.cards.filter(c=>c.placed===tier).map(c=>c.word);
        assert.deepEqual(words,[...words].sort());
      }
      const authored=(await child.state()).round.cards.find(c=>c.id===input.id);
      assert.equal(authored.owner,child.name);
      assert.equal(r.topic,null);
    }
  }
  assert.equal((await parent.send('judge',{win:true})).status,409);
  await setter.send('leave');
  const fallback=Object.values(players).find(p=>p!==parent&&p!==setter);
  assert.equal((await fallback.state()).round.canJudge,true);
  await fallback.send('judge',{win:true});
  assert.equal((await parent.state()).round.topic,topic);
  const final=await parent.state();
  assert.deepEqual(
    final.round.cards.map(c=>c.owner).sort(),
    h.raw().round.cards.map(c=>c.owner).sort(),
  );
  const nonHost=final.host===parent.name?fallback:parent;
  assert.equal((await nonHost.send('lobby')).status,409);
  assert.equal((await players[final.host].send('lobby')).status,200);
});

test('only one competing proposal is committed and stale vote cannot cross candidates',async()=>{
  const {host,players,setter}=await round(1);
  await setter.send('topic',{source:'custom',word:'テスト'});
  let r=(await host.state()).round;
  const writer=players[r.turn];
  const voters=Object.values(players).filter(p=>p!==writer);
  const {input}=(await writer.state()).round;
  await writer.send('word',{card:input.id,word:'テスト'});
  r=(await host.state()).round;
  const outcomes=await Promise.all(voters.map((v,i)=>v.send('propose',{card:input.id,tier:r.tiers?.[i]??['A','B'][i]},r)));
  assert.deepEqual(outcomes.map(v=>v.status).sort(),[200,409]);
  const old=(await host.state()).round;
  await voters[0].send('vote',{proposal:old.proposal.id,choice:'bad'});
  await voters[0].send('propose',{card:input.id,tier:'C'});
  assert.equal((await voters[0].send('vote',{proposal:old.proposal.id,choice:'good'},old)).status,409);
  assert.equal((await host.state()).round.lives,3);
});

test('ten players complete a hard 100-card mode 1 round and every card appears once',async()=>{
  const h=harness();
  const group=await Promise.all(Array.from({length:10},(_,i)=>h.join('seat'+i)));
  const host=group.find(p=>p.name===h.raw().host);
  await host.send('choose',{choice:'tier'});
  await host.send('settings',{settings:{difficulty:'hard',cardsPerPlayer:10,mode1Lives:30}});
  await host.send('start');
  const who=id=>group.find(p=>p.name===id);
  await who(h.raw().round.setter).send('topic',{source:'random'});
  for (let i=0;i<100;i++) {
    const {round}=h.raw();
    const card=round.cards[i], writer=who(card.owner);
    const view=(await writer.state()).round;
    const voters=group.filter(p=>p!==writer);
    assert.equal((await writer.send('word',{card:view.input.id,word:'カード '+i})).status,200);
    assert.equal((await voters[0].send('propose',{card:card.id,tier:card.answer})).status,200);
    const r=(await voters[0].state()).round;
    const votes=await Promise.all(voters.map(p=>p.send('vote',{proposal:r.proposal.id,choice:'good'},r)));
    assert.ok(votes.every(v=>v.status===200));
    assert.equal((await host.send('next')).status,200);
  }
  const r=(await host.state()).round;
  assert.equal(r.phase,'result');
  assert.equal(r.fixed,100);
  assert.equal(new Set(r.cards.map(c=>c.id)).size,100);
  assert.equal(new Set(r.cards.map(c=>c.placed)).size,7);
});

test('topic chooser supports reroll and custom input, and hides candidate and topic from a nominated parent', async()=>{
  const {host,b,c,parent,setter}=await round(3,{nominatedParent:'b',nominatedSetter:'c'});
  assert.equal(parent,b);
  assert.equal(setter,c);
  const before=(await c.state()).round;
  assert.ok(before.candidate);
  assert.equal(Object.hasOwn((await b.state()).round,'candidate'),false);
  assert.equal((await host.send('reroll')).status,409);
  assert.equal((await c.send('reroll')).status,200);
  const changed=(await c.state()).round;
  assert.notEqual(changed.candidate,before.candidate);
  assert.equal((await c.send('topic',{source:'random'},before)).status,409);
  assert.equal((await c.send('topic',{source:'custom',word:'  '})).status,400);
  const topic='自由に選ぶお題';
  assert.equal((await c.send('topic',{source:'custom',word:topic})).status,200);
  assert.equal((await c.state()).round.topic,topic);
  assert.equal((await b.state()).round.topic,null);
  assert.equal((await host.state()).settings.nominatedSetter,null);
});

test('mode 1 nomination is one-time and skips no one in random rotation',async()=>{
  const h=harness();
  const [host,b,c]=await Promise.all(['h','b','c'].map(name=>h.join(name)));
  const owner=[host,b,c].find(p=>p.name===h.raw().host);
  const player=owner===b?c:b;
  await owner.send('choose',{choice:'tier'});
  assert.equal((await owner.send('settings',{settings:{nominatedMode1Setter:player.name}})).status,200);
  await owner.send('start');
  assert.equal(h.raw().round.setter,player.name);
  assert.equal(h.raw().rotation.setter,null);
  await owner.send('end');
  const cycle=[];
  for (let i=0;i<3;i++) {
    await owner.send('start');
    cycle.push(h.raw().round.setter);
    await owner.send('end');
  }
  assert.equal(new Set(cycle).size,3);
});

test('fixed-index shuffle keeps its input intact and retains deterministic draw calls',()=>{
  const values = ['A','B','C','D','E'];
  const random = ()=>0;
  assert.deepEqual(shuffle(values,random),['B','C','D','E','A']);
  assert.deepEqual(shuffle(values,random,0,2),['A','D','C','E','B']);
  assert.deepEqual(shuffle(values,random,0,0,1,2,3,4),values);
  assert.notEqual(shuffle(values,0),values);
  assert.equal(shuffle(values,0)[0],'A');
  assert.deepEqual(shuffle([],0,2),[]);
  assert.deepEqual(values,['A','B','C','D','E']);
});

test('the host sets the topic setter first and synchronizes parent and player order in both guessing modes',async()=>{
  const h=harness();
  const [a,b,c,d,e] = await Promise.all(['A','B','C','D','E'].map(name=>h.join(name)));
  await a.send('choose',{choice:'tier'});
  const set = settings => a.send('settings',{settings});
  const order = state => state.players.map(p=>p.id);
  assert.equal((await set({mode:2,nominatedParent:'B'})).status,409);
  assert.equal((await set({mode:2,nominatedSetter:'E',nominatedParent:'E'})).status,409);
  const wrapped = (await set({mode:2,nominatedSetter:'E'})).state;
  assert.equal(wrapped.settings.nominatedParent,'A');
  assert.deepEqual(order(wrapped),['A','B','C','D','E']);
  const defaultParent = (await set({nominatedSetter:'C'})).state;
  assert.equal(defaultParent.settings.nominatedParent,'D');
  assert.deepEqual(order((await set({nominatedParent:'D'})).state),order(defaultParent));
  const reordered = (await set({nominatedParent:'E'})).state;
  assert.deepEqual(order(reordered),['C','E','A','B','D']);
  assert.deepEqual(order(await b.state()),order(reordered));
  assert.equal((await e.state()).host,'A');
  assert.equal((await d.send('shuffle')).status,409);

  const shuffled = (await a.send('shuffle')).state;
  assert.deepEqual(order(shuffled).slice(0,2),['C','E']);
  assert.deepEqual(order(shuffled).slice(2).sort(),['A','B','D']);
  assert.equal(shuffled.settings.nominatedParent,'E');
  const replacement = await h.join(c.name);
  assert.equal((await c.get()).status,401);
  assert.deepEqual(order(await replacement.state()),order(shuffled));

  const mode3 = (await set({mode:3,nominatedSetter:'E'})).state;
  assert.equal(mode3.settings.nominatedParent,order(shuffled)[2]);
  assert.equal((await set({nominatedSetter:null})).state.settings.nominatedParent,null);
  assert.equal((await set({mode:2})).state.settings.nominatedParent,'E');
  await a.send('start');
  const first = h.raw().round;
  assert.deepEqual(first.ids,order(shuffled));
  for (const client of [a,b,replacement,d,e]) {
    const state = await client.state();
    assert.deepEqual(order(state),first.ids);
    assert.deepEqual([state.round.setter,state.round.parent],['C','E']);
  }
  await a.send('end');
  await a.send('start');
  const next = h.raw().round;
  assert.deepEqual([next.setter,next.parent],['E',first.ids[2]]);
});

test('departures and stale stored nominations repair a nomination without changing the current round',async()=>{
  const h=harness();
  const a=await h.join('A'), b=await h.join('B'), c=await h.join('C'), d=await h.join('D');
  await a.send('choose',{choice:'tier'});
  const set = settings => a.send('settings',{settings});
  await set({mode:3,difficulty:'easy',nominatedSetter:'D'});
  await b.send('leave');
  assert.equal((await a.state()).settings.nominatedParent,'A');
  await set({nominatedParent:'C'});
  await c.send('leave');
  const state = await a.state();
  assert.deepEqual([state.settings.nominatedSetter,state.settings.nominatedParent],['D','A']);
  await a.send('start');
  assert.deepEqual([h.raw().round.setter,h.raw().round.parent],['D','A']);
  await a.send('end');
  await set({nominatedSetter:'D'});
  await d.send('leave');
  assert.equal((await a.state()).settings.nominatedSetter,null);
  assert.equal((await a.send('start')).status,409);

  const again = await h.join('B');
  const raw = h.raw();
  Object.assign(raw.settings,{nominatedParent:'B',nominatedSetter:'departed'});
  raw.nominees = {2:{setter:'B',parent:'departed'}};
  h.sqlite.prepare('UPDATE room SET state=?').run(JSON.stringify(raw));
  assert.equal((await again.state()).settings.nominatedParent,null);
  const restored = (await set({mode:2})).state;
  assert.deepEqual([restored.settings.nominatedSetter,restored.settings.nominatedParent],['B','A']);
  assert.equal((await a.send('start')).status,200);
  assert.deepEqual([h.raw().round.setter,h.raw().round.parent],['B','A']);
});

test('random guessing roles follow icon order with ten players and across rounds',async()=>{
  const h=harness();
  const group=[];
  for (let i=0;i<10;i++) group.push(await h.join('p'+i));
  const [host] = group;
  await host.send('choose',{choice:'tier'});
  await host.send('settings',{settings:{mode:2}});
  await host.send('shuffle');
  let previousParent;
  for (let i=0;i<11;i++) {
    assert.equal((await host.send('start')).status,200);
    const r=h.raw().round;
    assert.equal(r.ids.length,10);
    assert.equal(r.parent,r.ids[(r.ids.indexOf(r.setter)+1)%r.ids.length]);
    if (previousParent) assert.equal(r.setter,previousParent);
    previousParent = r.parent;
    await host.send('end');
  }
});


test('mode 2 input preview shows guesses at assigned tiers only to children when enabled',async()=>{
  for (const enabled of [true,false]) {
    const {h,players,parent,setter,topic}=await round(2,enabled?{}:{peekBoardWhileTyping:false});
    const children=Object.values(players).filter(p=>p!==parent);
    const watcher=await h.join('watcher');
    await setter.send('topic',{source:'custom',word:topic});
    const submitted=(await children[0].state()).round.input;
    const waiting=(await children[1].state()).round.input;
    assert.equal((await children[0].send('word',{card:submitted.id,word:'入力済みのカード'})).status,200);
    const view=await children[1].state();
    assert.equal(view.settings.peekBoardWhileTyping,enabled);
    assert.equal(view.round.input.id,waiting.id);
    assert.deepEqual(view.round.cards,enabled?[{
      id:submitted.id,word:'入力済みのカード',placed:submitted.tier,fixed:false,owner:children[0].name,
    }]:[]);
    for (const player of [parent,watcher]) assert.deepEqual((await player.state()).round.cards,[]);
    assert.equal(h.raw().round.cards.find(c=>c.id===submitted.id).placed,null);
  }
});

test('scoring is private until the final result, awards only the successful vote, and survives a life loss in history',async()=>{
  const {h,host,players,setter}=await round(1,{mode1Scoring:true,mode1Lives:2,mode1Wrong:'retry'});
  await setter.send('topic',{source:'custom',word:'得点確認'});
  async function write(word) {
    const card = h.raw().round.cards[h.raw().round.turn];
    await players[card.owner].send('word',{card:card.id,word});
    return card;
  }
  async function vote(card,tier,choice = 'good') {
    const voters = Object.values(players).filter(p=>p.name!==card.owner);
    assert.equal((await voters[0].send('propose',{card:card.id,tier})).status,200);
    const base = (await host.state()).round;
    const replies = await Promise.all(voters.slice(0,choice==='bad'?1:2)
      .map(p=>p.send('vote',{proposal:base.proposal.id,choice},base)));
    assert.ok(replies.every(r=>r.status===200));
  }
  const first = await write('最初');
  await vote(first,first.answer,'bad');
  assert.ok(Object.values(h.raw().round.scores).every(score=>score===0));
  await vote(first,['A','B','C'].find(tier=>tier!==first.answer));
  assert.ok(Object.values(h.raw().round.scores).every(score=>score===0));
  assert.equal((await host.state()).round.lives,1);
  await host.send('next');
  await vote(first,first.answer);
  assert.equal(Object.hasOwn((await host.state()).round,'scores'),false);
  assert.deepEqual((await host.history()).record,[]);
  await host.send('next');
  const second = await write('最後');
  await vote(second,['A','B','C'].find(tier=>tier!==second.answer));
  const final = (await host.state()).round;
  assert.equal(final.phase,'result');
  assert.equal(final.lives,0);
  assert.equal(final.initialLives,2);
  assert.equal(final.scores[first.owner],2);
  assert.equal(Object.values(final.scores).reduce((sum,score)=>sum+score,0),4);
  const watcher = await h.join('あとから');
  const list = (await watcher.history()).record;
  assert.equal(list.length,1);
  assert.equal(list[0].id,final.id);
  const saved = (await watcher.history(final.id)).record;
  assert.deepEqual(saved.players.map(p=>p.score).sort(),[1,1,2]);
  assert.equal(saved.result.misses,2);
  assert.equal(saved.result.fixed,1);
  assert.equal(saved.result.win,false);
  assert.equal(saved.cards.find(c=>c.word==='最後').owner,second.owner);
  assert.equal(Object.hasOwn(saved,'votes'),false);
  assert.ok(saved.cards.every(c=>!Object.hasOwn(c,'position')));
  assert.equal((await h.req('history',null)).status,401);
  assert.equal((await watcher.send('resetHistory')).status,403);
  assert.equal((await host.send('resetHistory')).status,200);
  assert.deepEqual((await watcher.history()).record,[]);
  assert.equal((await watcher.history(final.id)).status,404);
  assert.deepEqual((await host.state()).round.scores,final.scores);
});

test('history omits unfinished rounds, expires after 30 minutes, and is deleted upon access',async()=>{
  const {h,host,parent,players,setter}=await round(3);
  assert.equal((await parent.state()).round.initialLives,1);
  await setter.send('topic',{source:'custom',word:'消える履歴'});
  assert.equal((await host.send('commonSettings',{minutes:30})).status,200);
  for (const player of Object.values(players).filter(p=>p!==parent)) {
    for (let i=0;i<2;i++) {
      const {input} = (await player.state()).round;
      await player.send('word',{card:input.id,word:player.name+i});
    }
  }
  await setter.send('judge',{win:false});
  const {id} = (await host.state()).round;
  assert.equal((await host.history(id)).record.result.lives,0);
  assert.equal((await host.history(id)).record.result.initialLives,1);
  await host.send('start');
  await host.send('end');
  assert.deepEqual((await host.history()).record.map(record=>record.id),[id]);
  h.advance(30*60*1000-1);
  const next = await h.join('新しい参加者');
  assert.equal((await next.history(id)).status,200);
  h.advance(1);
  await next.history();
  assert.equal(await h.db.prepare('SELECT * FROM round_history').first(),null);
  assert.equal((await next.history(id)).status,404);
});

test('mode 2 appends a repositioned card to the end of the target tier in play and history',async()=>{
  const {h,host,parent,players,setter}=await round(2,{mode2Rule:'accuracy',mode2Target:100,mode2Attempts:1});
  await setter.send('topic',{source:'custom',word:'配置順'});
  for (const player of Object.values(players).filter(p=>p!==parent)) {
    for (let i=0;i<2;i++) {
      const {input} = (await player.state()).round;
      await player.send('word',{card:input.id,word:player.name+i});
    }
  }
  const {queue,cards} = h.raw().round;
  const answers = queue.map(id=>cards.find(card=>card.id===id).answer);
  const tiers = answers.join('')==='AABC' ? ['A','A','C','B'] : ['A','A','B','C'];
  const order = [];
  for (let i=0;i<4;i++) {
    const {current} = (await parent.state()).round;
    order.push(current.id);
    await parent.send('place',{card:current.id,tier:tiers[i]});
  }
  const arranged = [...order].sort((a,b)=>tiers[order.indexOf(a)].localeCompare(tiers[order.indexOf(b)]));
  assert.deepEqual((await host.state()).round.cards.map(c=>c.id),arranged);
  const [first,second,...rest] = arranged;
  await parent.send('select',{card:first});
  await parent.send('place',{card:first,tier:'A'});
  await parent.send('submit');
  const final = (await host.state()).round;
  assert.deepEqual(final.cards.map(c=>c.id),[second,first,...rest]);
  const saved = (await host.history(final.id)).record;
  assert.deepEqual(saved.cards.map(c=>c.id),[second,first,...rest]);
  assert.ok(saved.players.every(p=>!Object.hasOwn(p,'score')));
  assert.deepEqual([final.lives,final.initialLives],[0,1]);
  assert.deepEqual([saved.result.lives,saved.result.initialLives],[0,1]);
});

test('mode 2 perfect history saves the last submission even when a previous answer scored higher',async()=>{
  const {h,host,parent,players,setter}=await round(2,{mode2Rule:'perfect',mode2Attempts:3});
  await setter.send('topic',{source:'custom',word:'最後の回答'});
  for (const child of Object.values(players).filter(player=>player!==parent)) {
    for (let i=0;i<2;i++) {
      const {input} = (await child.state()).round;
      await child.send('word',{card:input.id,word:child.name+i});
    }
  }
  const cards = h.raw().round.cards;
  const tiers = ['A','B','C'];
  const boards = tiers.flatMap(a=>tiers.flatMap(b=>tiers.flatMap(c=>tiers.map(d=>[a,b,c,d]))))
    .filter(board=>new Set(board).size===tiers.length);
  for (let attempt=1;attempt<=3;attempt++) {
    const target = boards.find(board=>cards.filter((card,i)=>card.answer===board[i]).length===4-attempt);
    const byId = new Map(cards.map((card,i)=>[card.id,target[i]]));
    if (attempt===1) {
      for (const id of h.raw().round.queue) await parent.send('place',{card:id,tier:byId.get(id)});
    } else {
      for (const card of cards) {
        await parent.send('select',{card:card.id});
        await parent.send('place',{card:card.id,tier:byId.get(card.id)});
      }
    }
    assert.equal((await parent.send('submit')).status,200);
    const result = (await host.state()).round;
    assert.deepEqual([result.lives,result.initialLives,result.feedback.score],[3-attempt,3,4-attempt]);
    assert.deepEqual((await host.history()).record,[]);
    await host.send('next');
  }
  const final = (await host.state()).round;
  assert.equal(final.result.win,false);
  const saved = (await host.history(final.id)).record;
  assert.deepEqual([saved.result.lives,saved.result.initialLives,saved.result.correctCount],[0,3,1]);
  assert.deepEqual(saved.cards.map(c=>[c.id,c.placed]),final.cards.map(c=>[c.id,c.placed]));
});

test('parent author visibility is independent for the two guessing modes and defaults to hidden',async()=>{
  for (const mode of [2,3]) {
    for (const enabled of [false,true]) {
      const otherSetting = mode===2 ? 'mode3ShowAuthors' : 'mode2ShowAuthors';
      const setting = mode===2 ? 'mode2ShowAuthors' : 'mode3ShowAuthors';
      const {h,host,parent,players,setter,topic} = await round(mode,{
        mode2Rule:'accuracy', [otherSetting]:!enabled, ...(enabled ? {[setting]:true} : {}),
      });
      await setter.send('topic',{source:'custom',word:topic});
      const children = Object.values(players).filter(p=>p!==parent);
      for (const child of children) {
        for (let i=0;i<2;i++) {
          const {input} = (await child.state()).round;
          await child.send('word',{card:input.id,word:child.name+i});
          if (mode===3) assert.equal((await parent.state()).round.topic,null);
        }
      }
      let view = await parent.state();
      assert.equal(view.settings[setting],enabled);
      if (mode===2) {
        assert.ok(view.round.current);
        assert.equal(Object.hasOwn(view.round.current,'owner'),enabled);
        for (const id of h.raw().round.queue) {
          const card = h.raw().round.cards.find(c=>c.id===id);
          await parent.send('place',{card:id,tier:card.answer});
        }
      }
      view = await parent.state();
      assert.equal(view.round.cards.length,4);
      assert.ok(view.round.cards.every(card=>Object.hasOwn(card,'owner')===enabled));
      assert.ok((await children[0].state()).round.cards.every(card=>Object.hasOwn(card,'owner')));
      if (mode===2) await parent.send('submit');
      else await setter.send('judge',{win:true});
      const result = (await parent.state()).round;
      assert.equal(result.phase,'result');
      const history = (await host.history(result.id)).record;
      assert.deepEqual(history.cards.map(card=>card.owner),result.cards.map(card=>card.owner));
      assert.ok(result.cards.every(card=>children.some(child=>child.name===card.owner)));
    }
  }
});

test('concurrent normalized names are unique within a round and reusable in a later match',async()=>{
  for (const mode of [2,3,4]) {
    const {h,host,setter,players,parent} = await round(mode);
    await setter.send('topic',{source:'custom',word:'重複テスト'});
    const [first,second] = Object.values(players).filter(p=>p!==parent);
    const [a,b] = await Promise.all([first.state(),second.state()]);
    const responses = await Promise.all([
      first.send('word',{card:a.round.input.id,word:'  ＡＢＣ  '},a.round),
      second.send('word',{card:b.round.input.id,word:'ABC'},b.round),
    ]);
    assert.equal(responses.filter(response=>response.status===200).length,1);
    assert.equal(responses.find(response=>response.status!==200).code,'duplicateCard');
    const winner = responses[0].status===200 ? first : second;
    const loser = winner===first ? second : first;
    const {input} = (await winner.state()).round;
    assert.equal((await winner.send('word',{card:input.id,word:'ABC'})).code,'duplicateCard');
    if (mode===4) {
      const [saved] = (await winner.state()).round.ownCards;
      assert.equal((await loser.send('editWord',{card:saved.id,word:'改名'})).status,409);
      assert.equal((await winner.send('editWord',{card:saved.id,word:'改名'})).status,200);
      const {input} = (await loser.state()).round;
      assert.equal((await loser.send('word',{card:input.id,word:'ABC'})).status,200);
    }
    await host.send('end');
    await host.send('start');
    const next = (await host.state()).round;
    await players[next.setter].send('topic',{source:'custom',word:'別対戦'});
    const writer = Object.values(players).find(p=>p.name!==next.parent);
    const current = (await writer.state()).round.input;
    assert.equal((await writer.send('word',{card:current.id,word:'ABC'})).status,200);
    assert.equal(h.raw().round.cards.filter(card=>card.word).length,1);
  }
});

test('tier guessing rejects empty tiers and keeps all placements for correction',async()=>{
  const {parent,players,setter} = await round(2);
  await setter.send('topic',{source:'custom',word:'空のTier'});
  for (const player of Object.values(players).filter(p=>p!==parent)) {
    for (let i=0;i<2;i++) {
      const {input} = (await player.state()).round;
      await player.send('word',{card:input.id,word:player.name+i});
    }
  }
  for (let i=0;i<4;i++) {
    const {current} = (await parent.state()).round;
    await parent.send('place',{card:current.id,tier:'A'});
  }
  const before = (await parent.state()).round;
  const refused = await parent.send('submit');
  assert.equal(refused.code,'incompleteBoard');
  assert.match(refused.error,/未使用：B、C/);
  assert.deepEqual((await parent.state()).round.cards,before.cards);
  for (const [i,tier] of ['B','C'].entries()) {
    const card = before.cards[i].id;
    await parent.send('select',{card});
    await parent.send('place',{card,tier});
  }
  assert.equal((await parent.send('submit')).status,200);
});

test('consensus isolates HTTP views, compares finalized boards, and saves one complete history',async()=>{
  for (const withMismatch of [false,true]) {
    const {h,c,setter,topic,players} = await round(4,{mode4ShowAuthors:withMismatch});
    let {host,b} = players;
    const entrants = Object.values(players);
    assert.equal((await h.req('join',{name:b.name},b.token)).token,b.token);
    const watcher = await h.join('watcher');
    assert.equal((await setter.send('topic',{source:'custom',word:topic})).status,200);
    const initial = (await host.state()).round;
    for (const i of [0,1]) {
      const results = await Promise.all(entrants.map(async player=>{
        const r = (await player.state()).round;
        assert.equal(r.inputRemaining,2-i);
        assert.ok(r.input.tier);
        return player.send('word',{card:r.input.id,word:player.name+i},r);
      }));
      assert.ok(results.every(response=>response.status===200));
      if (i===0) {
        const previous = b;
        const before = (await previous.state()).round;
        b = await h.join(previous.name);
        assert.ok(b.token);
        assert.notEqual(b.token,previous.token);
        assert.equal((await previous.get()).status,401);
        assert.deepEqual((await b.state()).round,before);
        entrants[entrants.indexOf(previous)] = b;
        for (const player of entrants) {
          const view = await player.state();
          assert.deepEqual(view.round.ownCards.map(card=>card.word),[player.name+i]);
          assert.deepEqual(view.round.cards,[]);
          assert.ok(view.players.filter(p=>!p.spectator).every(p=>p.mark===1));
        }
        assert.deepEqual((await watcher.state()).round.cards,[]);
        assert.equal((await watcher.state()).round.ownCards,undefined);
      }
    }
    const opening = await Promise.all(entrants.map(player=>player.state()));
    const order = opening[0].round.displayOrder;
    assert.equal(order.length,6);
    assert.equal(opening[0].round.version,initial.version+1);
    for (const {round:r} of opening) {
      assert.equal(r.phase,'placement');
      assert.deepEqual(r.displayOrder,order);
      assert.deepEqual(r.unplaced.map(card=>card.id),order);
      assert.equal(r.current.id,order[0]);
      assert.ok(r.unplaced.every(card=>!Object.hasOwn(card,'answer') && Object.hasOwn(card,'owner')===withMismatch));
    }
    assert.deepEqual((await watcher.state()).round.cards,[]);
    assert.equal((await host.send('submit')).code,'incompleteBoard');
    for (const [i,card] of order.entries()) {
      const results = await Promise.all(entrants.map((player,index)=>
        player.send('place',{card,tier:index===0?'A':['B','C','A'][i%3]})));
      assert.ok(results.every(response=>response.status===200));
      const second = await b.state();
      if (i===0) {
        const previous = b;
        b = await h.join(previous.name);
        assert.equal((await previous.send('place',{card,tier:'C'},second.round)).status,401);
        assert.deepEqual((await b.state()).round,second.round);
        entrants[entrants.indexOf(previous)] = b;
      }
      assert.equal(second.round.remaining,order.length-i-1);
      assert.ok(second.round.cards.every((card,j)=>card.placed===['B','C','A'][j%3]));
      assert.equal(second.players.find(player=>player.id===host.name).mark<=order.length-i-1,true);
      if (i<order.length-1) assert.equal(second.round.current.id,order[i+1]);
    }
    const failed = await host.send('submit');
    assert.equal(failed.code,'incompleteBoard');
    assert.match(failed.error,/未使用：B、C/);
    for (const [i,id] of order.entries()) {
      if (i%3!==2) assert.equal((await host.send('place',{card:id,tier:['B','C'][i%3]})).status,200);
    }
    if (withMismatch) assert.equal((await host.send('place',{card:order[0],tier:'C'})).status,200);
    const draft = (await host.state()).round;
    assert.deepEqual(draft.displayOrder,order);
    assert.equal(draft.cards.length,6);
    assert.equal((await b.state()).players.find(p=>p.id===host.name).mark,0);
    const payload = {type:'submit',id:crypto.randomUUID(),game:'tier',scope:draft.id,round:draft.id,version:draft.version,draftRevision:draft.draftRevision};
    assert.equal((await h.req('action',payload,host.token)).status,200);
    assert.equal((await h.req('action',payload,host.token)).status,200);
    const originalHost = host;
    const submitted = (await originalHost.state()).round;
    host = await h.join(originalHost.name);
    assert.equal((await originalHost.get()).status,401);
    const resumed = await host.state();
    assert.equal(resumed.host,host.name);
    assert.deepEqual(resumed.round,submitted);
    h.advance(16_000);
    const wait = (await host.state()).round;
    assert.equal(wait.final,true);
    assert.deepEqual(wait.cards,draft.cards);
    assert.equal(wait.remaining,0);
    assert.equal(wait.canPlace,undefined);
    assert.notDeepEqual((await b.state()).round.cards,wait.cards);
    assert.deepEqual((await watcher.state()).round.cards,[]);
    assert.equal(wait.displayOrder,undefined);
    assert.equal(wait.result,undefined);
    assert.equal((await host.send('place',{card:order[0],tier:'A'})).status,409);
    assert.equal((await b.state()).players.find(p=>p.id===host.name).mark,'done');
    assert.deepEqual((await host.history()).record,[]);
    const finished = await Promise.all([b.send('submit'),c.send('submit')]);
    assert.ok(finished.every(response=>response.status===200));
    const result = (await host.state()).round;
    assert.equal(result.phase,'result');
    assert.equal(result.result.win,!withMismatch);
    assert.equal(result.result.matched,withMismatch?5:6);
    assert.deepEqual(result.result.mismatched,withMismatch?[order[0]]:[]);
    assert.ok(result.cards.every(card=>card.owner && card.answer));
    const history = await host.history();
    assert.equal(history.record.length,1);
    assert.equal((await host.history(result.id)).record.modeName,'全員一致モード');
    const saved = (await host.history(result.id)).record;
    assert.deepEqual(saved.result,result.result);
    assert.deepEqual(saved.cards,result.cards);
    assert.deepEqual(saved.players,result.players);
    assert.equal(saved.settings.mode4ShowAuthors,withMismatch);
    await host.send('lobby');
    assert.deepEqual((await host.history(result.id)).record,saved);
  }
});

test('a ten-person consensus match persists all 100 cards, ten boards and seven tiers',async()=>{
  const h=harness();
  const players=[];
  for (let i=0;i<10;i++) players.push(await h.join('player'+i));
  const [host] = players;
  await host.send('choose',{choice:'tier'});
  await host.send('settings',{settings:{mode:4,cardsPerPlayer:10,difficulty:'hard',nominatedMode1Setter:host.name}});
  await host.send('start');
  await host.send('topic',{source:'custom',word:'最大人数と枚数'});
  for (const player of players) {
    for (let i=0;i<10;i++) {
      const {input} = (await player.state()).round;
      assert.equal((await player.send('word',{card:input.id,word:player.name+'-'+i})).status,200);
    }
  }
  for (const player of players) {
    for (let i=0;i<100;i++) {
      const {round,tiers} = await player.state();
      assert.equal((await player.send('place',{card:round.current.id,tier:tiers[i%7]},round)).status,200);
    }
    assert.equal((await player.send('submit')).status,200);
  }
  const {round} = await host.state();
  const {record} = await host.history(round.id);
  assert.equal(record.cards.length,100);
  assert.equal(record.result.matched,100);
  assert.deepEqual(record.result.boards.map(board=>Object.keys(board).length),Array(10).fill(100));
});

test('lobby synchronizes hosts, settings and player order across games and restarts',async()=>{
  const h=harness();
  const host=await h.join('host'), guest=await h.join('guest'), third=await h.join('third');
  assert.equal((await guest.state()).game,null);
  assert.equal((await guest.send('browse',{choice:'circle-cross'})).status,409);
  assert.equal((await guest.send('choose',{choice:'tier'})).status,409);
  assert.equal((await host.send('shuffle')).status,200);
  const order = (await guest.state()).players.map(p=>p.id);
  assert.deepEqual([...order].sort(),['guest','host','third']);
  assert.equal((await guest.state()).host,'host');
  assert.equal((await host.send('choose',{choice:'tier'})).status,200);
  const tier = await host.state();
  await host.send('settings',{settings:{difficulty:'hard',cardsPerPlayer:4,mode:1,mode1Lives:6}});
  await host.send('settings',{settings:{mode:2,mode2Target:90}});
  await host.send('settings',{settings:{mode:1}});
  assert.equal((await guest.state()).settings.mode1Lives,6);
  await host.send('settings',{settings:{mode:2}});
  assert.equal((await guest.state()).settings.mode2Target,90);
  await host.send('settings',{settings:{mode:1}});
  assert.equal((await guest.send('commonSettings',{minutes:300})).status,409);
  assert.equal((await host.send('commonSettings',{minutes:300})).status,200);
  assert.equal((await host.send('lobby')).status,200);
  await host.send('browse',{choice:'circle-cross'});
  assert.equal((await guest.state()).selectedGame,'circle-cross');
  await host.send('choose',{choice:'circle-cross'});
  const delayed = await h.req('action',{id:crypto.randomUUID(),type:'start',
    scope:tier.scope,game:'tier',round:null,version:0},host.token);
  assert.equal(delayed.code,'stale');
  assert.deepEqual((await guest.state()).players.map(p=>p.id),order);
  await guest.send('leave');
  await third.send('leave');
  assert.match((await host.state()).startProblem,/2人以上/);
  assert.equal((await host.send('start')).status,409);
  await host.send('leave');
  const next = await h.join('next');
  assert.equal((await next.state()).game,null);
  assert.equal((await next.state()).common.historyMinutes,300);
  await next.send('choose',{choice:'tier'});
  const restored = (await next.state()).settings;
  assert.equal(restored.difficulty,'hard');
  assert.equal(restored.cardsPerPlayer,4);
  assert.equal(restored.mode1Lives,6);
});

test('Circle & Cross keeps hosted rules and hand privacy through takeover and stores one scoped history',async()=>{
  const h=harness();
  let host=await h.join('host');
  let guest=await h.join('guest');
  await host.send('browse',{choice:'circle-cross'});
  await host.send('choose',{choice:'circle-cross'});
  assert.equal((await host.send('start')).status,200);
  assert.equal((await host.send('settings',{settings:{mode:2}})).status,409);
  const initial=(await host.state()).round;
  assert.deepEqual(initial.players.map(p=>p.name),['host','guest']);
  assert.deepEqual(initial.players.map(p=>p.cards),[['○','○','○','×'],null]);
  const oldGuest = guest;
  guest = await h.join('guest');
  assert.equal((await oldGuest.get()).status,401);
  assert.deepEqual((await guest.state()).round.players.map(p=>p.cards),[null,['○','○','○','×']]);
  const byIndex = [host,guest], challenger = byIndex[initial.parent], opponent = byIndex[1-initial.parent];

  async function challenge(card) {
    assert.equal((await challenger.send('place',{card})).status,200);
    assert.equal((await opponent.send('place',{card:0})).status,200);
    assert.equal((await challenger.send('bid',{value:1})).status,200);
    assert.equal((await opponent.send('pass')).status,200);
    assert.equal((await challenger.send('reveal',{target:1-initial.parent})).status,409);
    assert.equal((await challenger.send('reveal',{target:initial.parent})).status,200);
  }
  await challenge(3);
  assert.equal((await challenger.state()).round.phase,'loss');
  assert.equal((await opponent.send('lose',{card:3})).status,409);
  assert.equal((await challenger.send('lose',{card:3})).status,200);
  assert.equal((await challenger.state()).round.players[initial.parent].count,3);
  assert.equal((await challenger.send('next')).status,200);
  await challenge(0);
  assert.equal((await challenger.send('next')).status,200);
  await challenge(0);
  const result = (await host.state()).round;
  assert.equal(result.phase,'finished');
  assert.equal(result.winner,initial.parent);
  const saved = (await guest.history(result.id)).record;
  assert.equal(saved.gameId,'circle-cross');
  assert.equal(saved.winner,challenger.name);
  assert.deepEqual(saved.board.players.map(p=>p.cards),[null,null]);
  assert.equal((await host.history()).record.length,1);
  assert.equal((await host.send('lobby')).status,200);
  assert.equal((await guest.history()).record.length,1);
  await host.send('browse',{choice:'tier'});
  await host.send('choose',{choice:'tier'});
  assert.deepEqual((await guest.history()).record,[]);
  assert.equal((await guest.history(result.id)).status,404);
  // A guest can continue browsing the history opened in the lobby or Circle & Cross.
  const pinnedHistory = (scope,id) => h.req(
    'history'+(id?'/'+id:'')+'?game='+scope,null,guest.token);
  assert.deepEqual((await pinnedHistory('all')).record.map(record=>record.id),[result.id]);
  assert.deepEqual((await pinnedHistory('circle-cross',result.id)).record,saved);
  assert.deepEqual((await pinnedHistory('all',result.id)).record,saved);
  assert.equal((await pinnedHistory('tier',result.id)).status,404);
  assert.equal((await pinnedHistory('invalid')).status,400);
  assert.equal((await h.req('history?game=all',null)).status,401);
  assert.equal((await host.send('resetHistory')).status,200);
  await host.send('lobby');
  assert.equal((await guest.history()).record.length,1);
  await host.send('resetHistory');
  assert.deepEqual((await guest.history()).record,[]);
});

const seats = s => s.players.filter(p=>!p.spectator).map(p=>p.id);
const watchers = s => s.players.filter(p=>p.spectator).map(p=>p.id);

test('Circle & Cross requires explicit spectators and keeps ten room members', async()=>{
  const h = harness();
  const A = await h.join('A');
  await A.send('browse',{choice:'circle-cross'});
  await A.send('choose',{choice:'circle-cross'});
  const [B,C,D,E,F,G,H,I,J] = await Promise.all([...'BCDEFGHIJ'].map(id=>h.join(id)));
  const roster = [A,B,C,D,E,F,G,H,I,J];
  const initial = await A.state();
  const order = initial.players.map(p=>p.id);
  assert.equal(order.length,10);
  assert.deepEqual(seats(initial),order);
  assert.deepEqual(watchers(initial),[]);
  assert.match(initial.startProblem,/4人を観戦者/);
  assert.equal((await A.send('start')).status,409);
  const spectators = order.slice(6);
  for (const id of spectators) assert.equal((await A.send('participation',{player:id,spectating:true})).status,200);
  assert.equal((await A.state()).startProblem,'');
  assert.equal((await h.join('K')).code,'full');

  const [disconnected,leaver] = order.slice(1,3).map(id=>roster.find(p=>p.name===id));
  const keepalive = roster.filter(p=>p!==disconnected);
  for (let i=0;i<3;i++) {
    h.advance(12_000);
    await Promise.all(keepalive.map(p=>p.get()));
  }
  const inGrace = await A.state();
  assert.equal(inGrace.players.find(p=>p.id===disconnected.name).online,false);
  assert.deepEqual(seats(inGrace),order.slice(0,6));
  assert.match(inGrace.startProblem,/切断中のプレイヤー/);
  assert.equal((await A.send('start')).status,409);
  assert.equal((await A.send('transfer',{player:disconnected.name})).status,409);
  assert.equal((await A.send('participation',{player:disconnected.name,spectating:true})).status,200);
  assert.equal((await A.state()).startProblem,'');
  const restored = await h.join(disconnected.name);
  assert.equal((await disconnected.get()).status,401);
  assert.equal((await restored.state()).players.find(p=>p.id===restored.name).participation,'spectator');
  assert.equal((await A.send('participation',{player:restored.name,spectating:false})).status,200);

  await Promise.all([restored.send('leave'),leaver.send('leave')]);
  const remaining = order.filter(id=>id!==restored.name && id!==leaver.name);
  assert.deepEqual(seats(await A.state()),remaining.filter(id=>!spectators.includes(id)));
  assert.deepEqual(watchers(await A.state()),spectators);

  const observingHost = roster.find(p=>p.name===spectators[0]);
  assert.equal((await A.send('transfer',{player:observingHost.name})).status,200);
  assert.equal((await observingHost.send('shuffle')).status,200);
  const shuffled = await observingHost.state();
  const shuffledIds = shuffled.players.map(p=>p.id);
  assert.deepEqual(seats(shuffled),shuffledIds.filter(id=>!spectators.includes(id)));
  assert.deepEqual(watchers(shuffled),shuffledIds.filter(id=>spectators.includes(id)));
  assert.equal((await observingHost.send('lobby')).status,200);
  assert.deepEqual(watchers(await A.state()),watchers(shuffled));
  await observingHost.send('browse',{choice:'tier'});
  await observingHost.send('choose',{choice:'tier'});
  assert.deepEqual(seats(await A.state()),seats(shuffled));
});

test('the selected mode can supply its own seat limit to shared room management',async()=>{
  const h = harness();
  const [a,b,c] = await Promise.all([...'ABC'].map(id=>h.join(id)));
  const host = [a,b,c].find(p=>p.name===h.raw().host);
  await host.send('choose',{choice:'tier'});
  const order = (await host.state()).players.map(p=>p.id);
  GAMES.tier.modeMax = {3:2};
  try {
    await host.send('settings',{settings:{mode:3,difficulty:'easy'}});
    assert.equal((await host.send('start')).status,409);
    assert.deepEqual(watchers(await host.state()),[]);
    assert.equal((await host.send('participation',{player:order[2],spectating:true})).status,200);
    assert.equal((await host.send('start')).status,200);
    assert.deepEqual(h.raw().round.ids,order.slice(0,2));
    await host.send('end');
    await host.send('settings',{settings:{mode:1}});
    assert.deepEqual(seats(await host.state()),order.slice(0,2));
    assert.deepEqual(watchers(await host.state()),order.slice(2));
  } finally {
    delete GAMES.tier.modeMax;
  }
});

test('expired room seats are freed during play, without changing the match, and can be reclaimed by name',async()=>{
  const h = harness();
  const A = await h.join('A'), B = await h.join('B');
  await A.send('browse',{choice:'circle-cross'});
  await A.send('choose',{choice:'circle-cross'});
  await A.send('start');
  const C = await h.join('C');
  const match = h.raw().round;
  assert.deepEqual(watchers(await C.state()),['C']);
  assert.deepEqual((await C.state()).round.players.map(p=>p.cards),[null,null]);
  for (const type of ['place','bid','pass','reveal','lose','next']) {
    assert.equal((await C.send(type,{card:0,value:1,target:0})).status,409);
  }
  for (let i=0;i<4;i++) {
    h.advance(12_000);
    await Promise.all([A.get(),C.get()]);
  }
  assert.equal((await B.get()).status,401);
  assert.deepEqual((await A.state()).players.map(p=>p.id),['A','C']);
  assert.deepEqual(h.raw().round,match);

  const newcomers = await Promise.all([...'DEFGHIJK'].map(id=>h.join(id)));
  assert.ok(newcomers.every(p=>p.token));
  assert.equal((await h.join('B')).code,'full');
  await newcomers[0].send('leave');
  const returned = await h.join('B');
  assert.deepEqual((await returned.state()).round.players.map(p=>p.cards),[null,['○','○','○','×']]);
  assert.equal((await B.get()).status,401);
  assert.deepEqual(h.raw().round,match);
  assert.equal(new Set((await A.state()).players.map(p=>p.color)).size,10);
});

test('observers fill the next match while the finished roster and history stay fixed',async()=>{
  const {h,host,parent,players,setter}=await round(3,{nominatedSetter:'host'});
  const watcher = await h.join('watcher');
  await setter.send('topic',{source:'custom',word:'未公開のお題'});
  for (const player of Object.values(players).filter(p=>p!==parent)) {
    for (let i=0;i<2;i++) {
      const {input} = (await player.state()).round;
      await player.send('word',{card:input.id,word:player.name+i});
    }
  }
  const watching = await watcher.state();
  assert.equal(watching.round.topic,null);
  assert.equal(watching.round.input,null);
  assert.ok(watching.round.cards.every(c=>!Object.hasOwn(c,'owner') && !Object.hasOwn(c,'answer')));
  assert.equal((await watcher.send('judge',{win:true})).status,409);
  await parent.send('leave');
  assert.deepEqual(watchers(await watcher.state()),['watcher']);
  await setter.send('judge',{win:true});
  const final = await watcher.state();
  const saved = (await watcher.history(final.round.id)).record;
  assert.deepEqual(seats(final),['host','c','watcher']);
  assert.deepEqual(final.roundPlayers.map(p=>p.id),['host','b','c']);
  assert.deepEqual(saved.players.map(p=>p.id),['host','b','c']);
  assert.equal((await host.send('start')).status,200);
  assert.deepEqual(h.raw().round.ids,['host','c','watcher']);
  assert.deepEqual((await watcher.history(final.round.id)).record,saved);
});

test('the last departure clears setup, active games and results but keeps saved settings and results',async()=>{
  for (const phase of ['setup','active','result']) {
    const h = harness();
    const A = await h.join('A'), B = await h.join('B');
    await A.send('choose',{choice:'tier'});
    await A.send('settings',{settings:{mode:3,difficulty:'easy',cardsPerPlayer:3,nominatedSetter:'A'}});
    await A.send('commonSettings',{minutes:300});
    if (phase!=='setup') await A.send('start');
    if (phase==='result') {
      await A.send('topic',{source:'custom',word:'履歴を保持'});
      for (let i=0;i<3;i++) {
        const {input} = (await A.state()).round;
        await A.send('word',{card:input.id,word:'カード'+i});
      }
      await A.send('judge',{win:true});
    }
    const V = await h.join('V');
    await Promise.all([A.send('leave'),B.send('leave')]);
    assert.equal((await V.state()).game,'tier');
    assert.equal((await V.state()).playing,phase==='active');
    await V.send('leave');
    const [X,Y] = await Promise.all([h.join('X'),h.join('Y')]);
    for (const player of [X,Y]) {
      const state = await player.state();
      assert.equal(state.game,null);
      assert.equal(state.selectedGame,'tier');
      assert.equal(state.round,null);
      assert.equal(state.common.historyMinutes,300);
      assert.equal(state.settings.cardsPerPlayer,3);
      assert.equal(state.settings.mode,3);
      assert.deepEqual(watchers(state),[]);
      assert.equal((await player.history()).record.length,phase==='result'?1:0);
    }
    assert.equal(h.raw().host,h.raw().players[0].id);
  }
});

test('next join resets an unattended match only after the last reconnection grace expires',async()=>{
  const h = harness();
  const A = await h.join('A'), B = await h.join('B');
  await A.send('browse',{choice:'circle-cross'});
  await A.send('choose',{choice:'circle-cross'});
  await A.send('start');
  const oldRound = h.raw().round.id;
  h.advance(44_999);
  const V = await h.join('V');
  assert.equal((await V.state()).round.id,oldRound);
  assert.deepEqual(watchers(await V.state()),['V']);
  assert.ok((await V.state()).players.filter(p=>p.id!=='V').every(p=>!p.online));
  await V.send('leave');
  h.advance(1);
  const [X,Y] = await Promise.all([h.join('X'),h.join('Y')]);
  const state = await Y.state();
  assert.equal(state.game,null);
  assert.equal(state.round,null);
  assert.equal(state.host,h.raw().players[0].id);
  assert.equal((await X.history()).record.length,0);
  const delayed = await h.req('action',{type:'place',id:crypto.randomUUID(),scope:oldRound,game:'circle-cross',
    round:oldRound,version:0,card:0},B.token);
  assert.equal(delayed.status,401);
});

test('concurrent start, arrival and departure use the same committed player roster',async()=>{
  for (let attempt=0;attempt<8;attempt++) {
    const h = harness();
    const host = await h.join('host');
    await host.send('browse',{choice:'circle-cross'});
    await host.send('choose',{choice:'circle-cross'});
    const players = await Promise.all([...'BCDEF'].map(id=>h.join(id)));
    const s = await host.state();
    const payload = {type:'start',id:crypto.randomUUID(),scope:s.scope,game:s.game,round:null,version:0};
    const [start,entrant,departure] = await Promise.all([
      h.req('action',payload,host.token), h.join('H'),
      h.req('action',{...payload,type:'leave',id:crypto.randomUUID()},players[0].token),
    ]);
    assert.ok(entrant.token);
    assert.ok([200,409].includes(departure.status));
    const final = await host.state();
    if (start.status === 409) {
      assert.equal(final.round,null);
      continue;
    }
    assert.equal(start.status,200);
    const frozen = h.raw().round.ids;
    assert.ok(frozen.length >= 5 && frozen.length <= 6);
    assert.equal(new Set(frozen).size,frozen.length);
    assert.equal(final.players.find(p=>p.id==='H').participation,frozen.includes('H')?'player':'entrant');
    assert.deepEqual(frozen.filter(id=>id!=='H'),s.players.map(p=>p.id).filter(id=>id!==players[0].name || frozen.includes(id)));
  }
});

test('version negotiation, strict screen scope and safe handling of stored legacy data',async()=>{
  const h=harness();
  assert.equal((await h.req('version')).version,VERSION);
  const host=await h.join('host'), guest=await h.join('guest');
  const lobby = await host.get();
  const small = await h.req('state',null,host.token,{
    'X-Room-Revision':String(lobby.revision),'X-Room-Online':lobby.online,
  });
  assert.equal(small.unchanged,true);
  assert.equal(small.state,undefined);
  const oldStart = await h.req('action',{id:crypto.randomUUID(),type:'choose',scope:null,game:null,choice:'tier'},
    host.token,{'X-App-Version':'1.9.9'});
  assert.equal(oldStart.code,'updateRequired');

  await host.send('choose',{choice:'tier'});
  assert.equal((await host.send('start')).status,200);
  const active = await host.get();
  const setter = active.state.round.setter === host.name ? host : guest;
  const topic = {id:crypto.randomUUID(),type:'topic',game:'tier',round:active.state.round.id,
    version:active.state.round.version,source:'custom',word:'継続テスト'};
  const previous = {'X-App-Version':'9.1.2'};
  assert.equal((await h.req('action',topic,setter.token,previous)).code,'stale');
  assert.equal((await h.req('action',{...topic,scope:active.state.scope},setter.token,previous)).status,200);
  assert.equal((await h.req('action',{...topic,id:crypto.randomUUID(),scope:active.state.scope},
    setter.token,{'X-App-Version':'invalid'})).code,'updateRequired');

  const stored = h.raw();
  Object.assign(stored.settings,{mode:'mode1',difficulty:'invalid',cardsPerPlayer:7,topicSource:'legacy'});
  delete stored.game;
  delete stored.scope;
  delete stored.selectedGame;
  stored.common = {historyMinutes:60,readyMs:'1000',graceMs:600};
  h.sqlite.prepare('UPDATE room SET state=?').run(JSON.stringify(stored));
  const lobbyView = await host.state();
  assert.equal(lobbyView.game,null);
  assert.equal(lobbyView.round,null);
  assert.equal(lobbyView.selectedGame,'tier');
  assert.equal(lobbyView.settings.mode,1);
  assert.equal(lobbyView.settings.difficulty,'normal');
  assert.equal(lobbyView.settings.cardsPerPlayer,7);
  assert.equal(lobbyView.settings.topicSource,undefined);
  assert.deepEqual(lobbyView.common,{historyMinutes:60,readyMs:1000,graceMs:600});

  const old = {id:crypto.randomUUID(),endedAt:100,topic:'旧履歴'};
  const badId = crypto.randomUUID();
  const good = {id:crypto.randomUUID(),gameId:'tier',endedAt:100,count:2,topic:'現行履歴'};
  const insert = h.sqlite.prepare('INSERT INTO round_history VALUES (?,?,?,?)');
  insert.run(old.id,100,JSON.stringify(old),JSON.stringify(old));
  insert.run(badId,100,'{broken','{broken');
  insert.run(good.id,100,JSON.stringify(good),JSON.stringify({...good,tiers:['A','B','C'],cards:[],players:[{id:'host'},{id:'guest'}],result:{win:true}}));
  assert.deepEqual((await h.req('history?game=tier',null,host.token)).record.map(r=>r.id),[good.id]);
  assert.deepEqual((await host.history()).record.map(r=>r.id),[good.id]);
  assert.equal((await host.history(old.id)).status,404);
  assert.equal((await host.history(badId)).status,404);
  assert.equal((await host.history(good.id)).record.gameId,'tier');
  assert.equal(h.sqlite.prepare('SELECT COUNT(*) AS count FROM round_history').get().count,3);
  assert.equal((await host.send('choose',{choice:'tier'})).status,200);
  assert.equal((await host.send('start')).status,200);
});

test('update information keeps every past release and filters shared changes by game',()=>{
  const all = releaseEntries();
  const soundsRelease = '9.2.0';
  const tier = releaseEntries('tier');
  const circle = releaseEntries('circle-cross');
  const avatarRelease = '5.1.0';
  const retainedTierReleases = all.filter(entry=>entry.version==='2.0.2' || /^([01]\.|2\.0\.[01]$)/.test(entry.version));
  const byVersion = Object.fromEntries(all.map(entry=>[entry.version,entry]));
  assert.deepEqual(tier.map(entry=>entry.version),[VERSION,'10.1.0',soundsRelease,avatarRelease,...retainedTierReleases.map(entry=>entry.version)]);
  assert.deepEqual(circle.map(entry=>entry.version),[soundsRelease,avatarRelease,'2.0.2','2.0.0']);
  assert.deepEqual(releaseEntries(BATTLE).map(entry=>entry.version),[soundsRelease,'6.1.1','6.1.0',avatarRelease,'3.0.0']);
  assert.deepEqual(releaseEntries(JOB_BATTLE).map(entry=>entry.version),[soundsRelease,'9.1.0','6.1.1','6.1.0',avatarRelease,'4.0.1','4.0.0']);
  assert.deepEqual(releaseEntries(NUMBER_CLASH).map(entry=>entry.version),[soundsRelease,'6.1.1',avatarRelease,'5.0.0']);
  assert.deepEqual(releaseEntries(FOUR).map(entry=>entry.version),[soundsRelease,'6.1.1','6.0.0']);
  assert.deepEqual(releaseEntries(WEREWOLF).map(entry=>entry.version),[soundsRelease,'7.0.0']);
  assert.deepEqual(releaseEntries(MEMORY_BATTLE).map(entry=>entry.version),[soundsRelease,'9.1.2','8.0.0']);
  assert.deepEqual(releaseEntries(ADVANCED_MEMORY_BATTLE).map(entry=>entry.version),[soundsRelease,'9.1.2','9.1.1','9.0.0']);
  assert.deepEqual(all.slice(0,22).map(entry=>entry.version),
    [VERSION,'11.0.1','11.0.0','10.1.0','10.0.0',soundsRelease,'9.1.2','9.1.1','9.1.0','9.0.1','9.0.0','8.0.0','7.0.0','6.1.1','6.1.0','6.0.0',avatarRelease,'5.0.0','4.1.1','4.0.1','4.0.0','3.0.0']);
  assert.deepEqual(releaseEntries(BLACK_WHITE_WAR).map(entry=>entry.version),['10.0.0']);
  assert.deepEqual(releaseEntries(HINT_GAME).map(entry=>entry.version),[VERSION,'11.0.1','11.0.0']);
  assert.equal(all[0].title,'スマートフォンの文字入力を改善');
  assert.deepEqual(all[0].changes.map(change=>change.gameIds),[['tier',HINT_GAME],[]]);
  assert.equal(byVersion['11.0.1'].title,'「ヒントかぶっちゃだめよ」の回答時間を追加');
  assert.equal(byVersion['11.0.0'].title,'「ヒントかぶっちゃだめよ」を追加');
  assert.equal(byVersion['10.1.0'].title,'観戦者とプレイヤー管理を刷新');
  assert.equal(byVersion['10.0.0'].title,'「白黒戦争」を追加');
  assert.equal(byVersion[soundsRelease].title,'全ゲームに効果音を追加');
  assert.deepEqual(byVersion[soundsRelease].changes,[{description:'全ゲームに効果音を追加しました。',gameIds:GAME_IDS.filter(id=>![BLACK_WHITE_WAR,HINT_GAME].includes(id))}]);
  assert.equal(byVersion['9.1.2'].title,'神経衰弱の終了画面と共通画面を改善');
  assert.deepEqual(byVersion['9.1.2'].changes.map(change=>change.gameIds),[[MEMORY_BATTLE,ADVANCED_MEMORY_BATTLE],[],[]]);
  assert.equal(byVersion['9.1.1'].title,'「真・バトル神経衰弱」に効果音を追加');
  assert.deepEqual(byVersion['9.1.1'].changes.map(change=>change.gameIds),[[ADVANCED_MEMORY_BATTLE],[]]);
  assert.equal(byVersion['9.1.0'].title,'「真・名前の知らないあのゲーム」に3職業を追加');
  assert.ok(byVersion['9.1.0'].changes.every(change=>change.gameIds.length===1 && change.gameIds[0]===JOB_BATTLE));
  assert.equal(byVersion['9.0.1'].title,'ゲーム一覧の見切れを修正');
  assert.ok(byVersion['9.0.1'].changes.every(change=>change.gameIds.length===0));
  assert.equal(byVersion['9.0.0'].title,'「真・バトル神経衰弱」を追加');
  assert.equal(byVersion['8.0.0'].title,'「バトル神経衰弱」を追加');
  assert.equal(byVersion['7.0.0'].title,'「人狼ゲーム」を追加');
  assert.equal(byVersion['6.1.1'].title,'時間制限システムの共通化');
  assert.equal(byVersion['6.1.1'].changes.length,3);
  assert.equal(byVersion['6.1.0'].title,'「名前の知らないあのゲーム」シリーズのバランスを調整');
  assert.equal(byVersion['6.0.0'].title,'『せーので四目』を追加');
  assert.equal(byVersion[avatarRelease].title,'プレイヤーアイコンと表示UIを刷新');
  assert.equal(byVersion['5.0.0'].title,'『ナンバークラッシュ』を追加');
  assert.equal(byVersion['4.1.1'].title,'ホーム画面用のアプリアイコン・名称を追加');
  assert.ok(byVersion['4.1.1'].changes.every(change=>change.gameIds.length===0));
  assert.equal(byVersion['4.0.1'].title,'「真・名前の知らないあのゲーム」に表記を統一');
  assert.equal(byVersion['4.0.0'].title,'「真・名前の知らないあのゲーム」を追加');
  assert.equal(byVersion['3.0.0'].title,'『名前の知らないあのゲーム』を追加');
  assert.ok(byVersion['2.0.3'].changes.every(change=>change.gameIds.length===0));
  assert.equal(tier[4].version,'2.0.2');
  assert.equal(tier[5].version,'2.0.1');
  const previous = tier.find(entry=>entry.version==='2.0.0');
  const shared = previous.changes.find(change=>change.gameIds.includes('circle-cross'));
  assert.ok(circle.find(entry=>entry.version===previous.version).changes.includes(shared));
  assert.ok(all.find(entry=>entry.version==='2.0.0').changes.some(change=>!change.gameIds.length));
  assert.ok([...tier[0].changes,...circle[0].changes].every(change=>change.gameIds.length));
});

const battleId = 'unknown-battle';
async function battleRoom(names,settings = {}) {
  const h = harness(), sessions = [];
  for (const name of names) sessions.push(await h.join(name));
  const [host] = sessions;
  assert.equal((await host.send('browse',{choice:battleId})).status,200);
  assert.equal((await host.send('choose',{choice:battleId})).status,200);
  assert.equal((await host.send('settings',{settings})).status,200);
  return {h,host,sessions};
}

test('battle: every mode supports its prescribed counts and team setup stays balanced',async()=>{
  for (const mode of ['royale','teams','boss']) {
    const {h,host,sessions} = await battleRoom(['A'],{mode});
    for (let size=1;size<=10;size++) {
      if (size > 1) sessions.push(await h.join(String(size)));
      const s = await host.state();
      const canStart = mode === 'royale' ? size >= 2 : mode === 'teams' ? size >= 4 && size%2 === 0 : size === 4;
      assert.equal(!s.startProblem,canStart);
      assert.deepEqual(watchers(s),[]);
      if (mode === 'teams' && size%2 === 0) {
        assert.deepEqual(s.battle.teams.pink,s.players.slice(0,size/2).map(p=>p.id));
      }
    }
    if (mode === 'teams') {
      assert.equal((await sessions[1].send('battleRandom')).status,409);
      assert.equal((await host.send('battleSwap',{pink:'2',blue:'8'})).status,200);
      await host.send('shuffle');
      const expected = (await host.state()).battle.teams;
      assert.deepEqual((await sessions[1].state()).battle.teams,expected);
      assert.ok(!expected.pink.includes('2') && expected.pink.includes('8'));
      await sessions[1].send('leave');
      const rebalanced = (await host.state()).battle.teams;
      assert.deepEqual(rebalanced.pink,expected.pink);
      assert.equal(rebalanced.blue.length,4);
      assert.ok(!rebalanced.blue.includes('2'));
      assert.equal((await host.send('start')).status,409);
      await h.join('replace');
      const randomized = (await host.send('battleRandom')).state.battle.teams;
      assert.equal(new Set([...randomized.pink,...randomized.blue]).size,10);
      assert.equal(randomized.pink.length,5);
      assert.equal(randomized.blue.length,5);
    }
    if (mode === 'boss') {
      for (const player of sessions.slice(4)) await host.send('participation',{player:player.name,spectating:true});
      assert.equal((await host.send('settings',{settings:{bossId:'10'}})).status,400);
      assert.equal((await host.send('settings',{settings:{bossId:'3'}})).status,200);
    }
    const started = await host.send('start');
    assert.equal(started.status,200);
    assert.equal(started.state.round.players.length,mode === 'boss' ? 4 : 10);
    if (mode === 'boss') assert.equal(started.state.round.boss,'3');
  }
  const {host} = await battleRoom(['A','B','C','D'],{mode:'boss'});
  const r = (await host.send('start')).state.round;
  assert.ok(r.players.some(p=>p.id === r.boss && p.hp === 9 && p.maxHp === 9));
});

test('boss sweeps at energy cap one and the final damage and player caps reach the history',async()=>{
  const {h,host,sessions} = await battleRoom(['A','B','C','D'],
    {mode:'boss',bossId:'A',hp:1,energy:1,seconds:null});
  const watcher = await h.join('観戦者');
  assert.equal((await host.send('participation',{player:watcher.name,spectating:true})).status,200);
  const started = (await host.send('start')).state.round;
  assert.equal(started.players[0].maxHp,3);
  h.advance(TURN_GRACE_DEFAULTS.readyMs);
  for (const session of sessions) {
    assert.equal((await session.send('battleMove',{turn:1,sequence:1,kind:'charge'})).status,200);
  }
  h.advance(TURN_GRACE_DEFAULTS.graceMs);
  assert.equal((await watcher.state()).round.players[0].energy,1);
  h.advance(started.settings.resultMs);
  assert.equal((await watcher.state()).round.turn,2);
  h.advance(TURN_GRACE_DEFAULTS.readyMs);
  const sweep = {turn:2,sequence:1,kind:'sweep'};
  assert.equal((await sessions[1].send('battleMove',sweep)).code,'battleInvalid');
  assert.equal((await host.send('battleMove',sweep)).status,200);
  for (const session of sessions.slice(1)) {
    assert.equal((await session.send('battleMove',{turn:2,sequence:1,kind:'charge'})).status,200);
  }
  h.advance(TURN_GRACE_DEFAULTS.graceMs);
  const finished = (await watcher.state()).round;
  assert.equal(finished.outcome.team,'boss');
  const detail = (await watcher.history(finished.id)).record;
  assert.deepEqual(detail.players.map(p=>[p.hp,p.energy,p.maxEnergy]),[[3,0,1],[0,1,1],[0,1,1],[0,1,1]]);
  assert.deepEqual(detail.previous.actions.A.effects,['B','C','D'].map(target=>({target,result:'hit',amount:1})));
});

test('battle: secret actions, concurrent changes, grace deadlines, once-only history and version compatibility',async()=>{
  const {h,host,sessions:[a,b]} = await battleRoom(['A','B'],{seconds:3,hp:1});
  const initial = (await host.send('start')).state;
  const observer = await h.join('観戦者');
  assert.equal((await observer.state()).players.find(p=>p.id === observer.name).spectator,true);
  const move = (session,id,turn,sequence,kind,target,version = 0) => h.req('action',{
    id,type:'battleMove',game:battleId,scope:initial.scope,round:initial.round.id,version,
    turn,sequence,kind,target,
  },session.token);
  const send = (session,turn,sequence,kind,target) => move(session,crypto.randomUUID(),turn,sequence,kind,target);
  assert.equal((await send(a,1,1,'charge')).code,'battleClosed');
  h.advance(1000);
  assert.equal((await send(observer,1,1,'charge')).status,403);
  assert.equal((await send(a,1,1,'strike','B')).code,'battleInvalid');
  const duplicate = crypto.randomUUID();
  await move(a,duplicate,1,3,'charge');
  const [oldA,firstB,repeatA] = await Promise.all([
    send(a,1,2,'guard'),send(b,1,1,'guard'),move(a,duplicate,1,4,'guard'),
  ]);
  assert.ok([oldA,firstB,repeatA].every(reply=>reply.status === 200));
  assert.equal((await a.state()).round.ownMove.kind,'charge');
  assert.equal((await a.state()).round.phase,'closing');
  for (const session of [b,observer]) {
    const view = (await session.state()).round;
    assert.equal(view.players.find(p=>p.id === 'A').submitted,true);
    assert.ok(!Object.hasOwn(view,'moves'));
    assert.ok(!Object.hasOwn(view.players[0],'kind'));
    assert.equal(view.previous,null);
  }
  assert.equal((await observer.state()).round.ownMove,null);
  const oldBuild = await h.req('state',null,observer.token,{'X-App-Version':'2.0.3'});
  assert.equal(oldBuild.state.game,null);
  assert.equal(oldBuild.state.playing,false);
  h.advance(799);
  assert.equal((await send(b,1,2,'charge')).status,200);
  assert.deepEqual((await a.state()).round.players.map(p=>[p.hp,p.energy]),[[1,0],[1,0]]);
  h.advance(1);
  assert.equal((await send(a,1,4,'guard')).code,'battleClosed');
  const review = (await b.state()).round;
  assert.equal(review.phase,'review');
  assert.deepEqual(review.players.map(p=>[p.hp,p.energy]),[[1,1],[1,1]]);
  assert.equal(review.previous.actions.A.kind,'charge');
  h.advance(1500);
  const next = (await observer.state()).round;
  assert.equal(next.turn,2);
  assert.equal(next.phase,'prepare');
  h.advance(1000);
  assert.equal((await send(b,1,5,'charge')).code,'battleClosed');
  await send(a,2,1,'strike','B');
  h.advance(3000);
  assert.equal((await b.state()).round.phase,'closing');
  h.advance(800);
  const replies = await Promise.all([a.state(),b.state(),observer.state()]);
  assert.ok(replies.every(s=>s.round.phase === 'result' && s.round.outcome.winner === 'A'));
  const [record] = (await host.history()).record;
  assert.equal(record.turn,2);
  assert.equal((await host.history()).record.length,1);
  const detail = (await observer.history(record.id)).record;
  assert.deepEqual(detail.players.map(p=>[p.id,p.hp,p.energy]),[['A',1,0],['B',0,2]]);
  assert.equal(detail.previous.actions.B.kind,'charge');
  assert.equal(detail.settings.seconds,3);
  assert.equal((await h.req('history?game=all',null,observer.token,{'X-App-Version':'2.0.3'})).code,'updateRequired');
  assert.equal((await host.send('start')).state.round.turn,1);
});

test('battle: no-limit turns wait, reconnect preserves moves and non-host synchronization advances expired seats',async()=>{
  const {h,host,sessions:[a,b,c,d]} = await battleRoom(['A','proto','C','D'],{mode:'teams',seconds:null});
  // The old limit allowed this name, and a saved session must still handle it.
  const legacy = h.raw();
  legacy.players.find(p=>p.id === 'proto').id = '__proto__';
  for (const team of Object.values(legacy.battleTeams ?? {})) {
    if (team.includes('proto')) team[team.indexOf('proto')] = '__proto__';
  }
  h.sqlite.prepare('UPDATE room SET state=?').run(JSON.stringify(legacy));
  const started = (await host.send('start')).state.round;
  h.advance(1000);
  const movement = (session,turn,sequence,kind) => session.send('battleMove',{turn,sequence,kind});
  await movement(a,1,1,'guard');
  await movement(b,1,1,'guard');
  const returned = await h.join('__proto__');
  assert.equal((await movement(b,1,2,'charge')).status,401);
  assert.equal((await returned.state()).round.ownMove.kind,'guard');
  assert.equal((await returned.state()).round.players.find(p=>p.id === '__proto__').team,started.players[1].team);
  await movement(returned,1,2,'charge');
  await movement(c,1,1,'charge');
  assert.equal((await returned.state()).round.phase,'select');
  h.advance(24_000);
  await Promise.all([returned.get(),c.get()]);
  assert.equal((await returned.state()).round.phase,'select');
  assert.equal((await returned.state()).host,'A');
  h.advance(22_000);
  assert.equal((await d.get()).status,401);
  assert.equal((await returned.state()).round.phase,'closing');
  assert.equal((await returned.state()).host,'__proto__');
  h.advance(800);
  const review = (await c.state()).round;
  assert.equal(review.previous.actions.A.kind,'guard');
  assert.ok(Object.hasOwn(review.previous.actions,'__proto__'));
  assert.equal(review.previous.actions.D.kind,'charge');
  h.advance(15_000);
  const next = (await c.state()).round;
  assert.equal(next.turn,2);
  assert.equal(next.phase,'prepare');
  h.advance(1000);
  const oldHost = await h.join('A');
  assert.equal((await oldHost.state()).round.players.find(p=>p.id === 'A').defense,1);
  await oldHost.send('leave');
  await movement(returned,2,1,'charge');
  assert.equal((await movement(c,2,1,'charge')).state.round.phase,'closing');
  assert.equal((await returned.send('next')).status,400);
});

test('job battle persists private drafts through reconnect, resolves concurrent choices, and saves distinct history',async()=>{
  const h=harness();
  const host=await h.join('host');
  const guest=await h.join('guest');
  const choice='job-battle';
  assert.equal((await host.send('browse',{choice})).status,200);
  assert.equal((await host.send('choose',{choice})).status,200);
  for (const settings of [{mode:'boss'},{hp:5},{energy:5}]) {
    assert.equal((await host.send('settings',{settings})).status,400);
  }
  assert.equal((await host.send('settings',{settings:{seconds:null}})).status,200);
  const started=await host.send('start');
  assert.equal(started.status,200);
  const draft=started.state.round.jobDraft;
  const watcher=await h.join('watcher');
  assert.equal((await watcher.state()).round.jobDraft,null);
  assert.equal((await watcher.send('battleJob',{job:draft.candidates[0]})).status,403);
  const resumed=await h.join('host');
  assert.equal((await host.get()).status,401);
  assert.deepEqual((await resumed.state()).round.jobDraft,draft);
  const guestRound=(await guest.state()).round;
  const guestJob=guestRound.jobDraft.candidates.find(job=>job !== 'magicKnight');
  assert.equal((await guest.send('battleJob',{job:guestJob})).status,200);
  assert.equal((await guest.send('battleJob',{job:guestRound.jobDraft.candidates.find(job=>job !== guestJob)})).status,409);
  let waiting=(await resumed.state()).round;
  assert.equal(waiting.jobsReady,1);
  assert.ok(waiting.players.every(p=>p.job === undefined));
  assert.deepEqual(waiting.jobDraft,draft);
  const hostJob=draft.candidates.find(job=>job !== 'magicKnight');
  assert.equal((await resumed.send('battleJob',{job:hostJob},started.state.round)).status,200);
  let r=(await resumed.state()).round;
  assert.equal(r.id,started.state.round.id);
  assert.equal(r.turn,1);
  assert.deepEqual((await watcher.state()).round.players.map(p=>p.job),[hostJob,guestJob]);
  assert.equal((await h.req('state',null,watcher.token,{'X-App-Version':'3.0.0'})).state.round,null);

  for (let i=0;i<12 && r.phase !== 'result';i++) {
    h.advance(TURN_GRACE_DEFAULTS.readyMs);
    const kind=i%2===0 ? 'charge' : 'strike';
    assert.equal((await resumed.send('battleMove',{turn:r.turn,sequence:1,kind,target:'guest'})).status,200);
    assert.equal((await guest.send('battleMove',{turn:r.turn,sequence:1,kind:'charge'})).status,200);
    h.advance(TURN_GRACE_DEFAULTS.graceMs);
    r=(await watcher.state()).round;
    if (r.phase==='review') {
      h.advance(r.settings.resultMs);
      r=(await resumed.state()).round;
    }
  }
  assert.equal(r.phase,'result');
  assert.equal(r.outcome.winner,'host');
  const history=await watcher.history();
  assert.equal(history.record.length,1);
  assert.equal(history.record[0].gameId,choice);
  assert.deepEqual((await watcher.history(r.id)).record.players.map(p=>[p.job,p.maxEnergy]),
    [hostJob,guestJob].map(job=>[job,job === 'fighter' ? 2 : 3]));
  assert.equal((await watcher.send('leave')).status,200);
  const replay=(await resumed.send('start')).state.round;
  assert.equal(replay.phase,'jobs');
  assert.notEqual(replay.id,r.id);
  const freshHost=(await resumed.state()).round;
  const freshGuest=(await guest.state()).round;
  const simultaneous=await Promise.all([
    resumed.send('battleJob',{job:freshHost.jobDraft.candidates[0]},freshHost),
    guest.send('battleJob',{job:freshGuest.jobDraft.candidates[0]},freshGuest),
  ]);
  assert.deepEqual(simultaneous.map(response=>response.status),[200,200]);
  assert.equal((await resumed.state()).round.turn,1);
});

test('job battle keeps summon targets private through action replies and reconnect, then publishes the posthumous hit',async()=>{
  const h = harness();
  const summoner = await h.join('Summoner');
  const opponent = await h.join('Opponent');
  await summoner.send('browse',{choice:JOB_BATTLE});
  await summoner.send('choose',{choice:JOB_BATTLE});
  await summoner.send('settings',{settings:{seconds:null}});
  assert.equal((await summoner.send('start')).status,200);
  const watcher = await h.join('Watcher');
  const fixture = h.raw();
  fixture.round.jobDraft[0].candidates = ['summoner','cleric','vampire'];
  fixture.round.jobDraft[1].candidates = ['warrior','cleric','magicKnight'];
  const save = state=>h.sqlite.prepare('UPDATE room SET state=? WHERE id=1').run(JSON.stringify(state));
  save(fixture);
  const oldClient = {'X-App-Version':'9.0.1'};
  assert.equal((await h.req('state',null,watcher.token,oldClient)).state.round,null);
  assert.equal((await summoner.send('battleJob',{job:'summoner'})).status,200);
  assert.equal((await opponent.send('battleJob',{job:'warrior'})).status,200);

  const prepared = h.raw();
  prepared.round.players.forEach(p=>Object.assign(p,{hp:1,energy:1}));
  save(prepared);
  h.advance(TURN_GRACE_DEFAULTS.readyMs);
  const move = (session,turn,kind,target) => session.send('battleMove',{turn,sequence:1,kind,target});
  assert.equal((await move(watcher,1,'summon','Opponent')).status,403);
  const submission = await move(summoner,1,'summon','Opponent');
  assert.equal(submission.status,200);
  assert.equal(submission.state.round.ownMove.target,'Opponent');
  assert.equal((await opponent.state()).round.ownMove,null);
  assert.equal((await watcher.state()).round.familiars,undefined);
  assert.equal((await move(opponent,1,'strike','Summoner')).status,200);
  h.advance(TURN_GRACE_DEFAULTS.graceMs);
  const publicReview = (await watcher.state()).round;
  assert.equal(publicReview.phase,'review');
  assert.equal(publicReview.outcome,null);
  assert.deepEqual(publicReview.familiars,[{owner:'Summoner'}]);
  assert.deepEqual(publicReview.previous.actions.Summoner.effects,[{result:'summoned'}]);
  assert.equal(publicReview.previous.actions.Summoner.target,null);
  assert.equal(publicReview.previous.familiars,undefined);
  assert.deepEqual((await opponent.state()).round.familiars,publicReview.familiars);
  assert.equal((await watcher.history()).record.length,0);
  const returned = await h.join('Summoner');
  const privateRound = (await returned.state()).round;
  assert.deepEqual(privateRound.familiars,[{owner:'Summoner',target:'Opponent'}]);
  assert.equal(privateRound.players.find(p=>p.id==='Summoner').hp,0);
  assert.equal((await summoner.get()).status,401);

  h.advance(publicReview.settings.resultMs);
  const next = (await watcher.state()).round;
  assert.equal(next.turn,2);
  h.advance(TURN_GRACE_DEFAULTS.readyMs);
  assert.equal((await move(returned,2,'summon','Opponent')).status,403);
  assert.equal((await move(opponent,2,'charge')).state.round.phase,'closing');
  h.advance(TURN_GRACE_DEFAULTS.graceMs);
  const final = (await watcher.state()).round;
  assert.equal(final.phase,'result');
  assert.deepEqual(final.outcome,{draw:true});
  assert.equal(final.familiars,undefined);
  assert.deepEqual(final.previous.familiars,[{owner:'Summoner',target:'Opponent',result:'hit',amount:1}]);
  assert.equal((await watcher.history()).record.length,1);
  const {record} = await watcher.history(final.id);
  assert.equal(record.players.length,2);
  assert.deepEqual(record.previous,final.previous);
  assert.equal((await h.req('history/'+final.id,null,watcher.token,oldClient)).code,'updateRequired');
  assert.equal((await h.req('state',null,watcher.token,{'X-App-Version':'9.1.2'})).state.round.id,final.id);
});

test('Number Clash uses private, ordered selections, early lock, timeout grace and reconnect',async()=>{
  const h=harness();
  const host=await h.join('host');
  assert.equal((await host.send('browse',{choice:'number-clash'})).status,200);
  assert.equal((await host.send('choose',{choice:'number-clash'})).status,200);
  assert.equal((await host.send('start')).status,409);
  const guests=await Promise.all(Array.from({length:6},(_,i)=>h.join('guest'+i)));
  assert.equal((await host.send('start')).status,409);
  await host.send('participation',{player:guests.at(-1).name,spectating:true});
  const state=await host.state();
  assert.deepEqual(state.numberSettings,{handSize:9,penalty:1,carryExtreme:true,seconds:10,
    revealMs:1000,judgmentMs:2000});
  assert.equal(state.players.filter(p=>p.spectator).length,1);
  const watcher=guests.find(({name})=>state.players.find(p=>p.id===name).spectator);
  const players=[host,...guests.filter(p=>p!==watcher)];
  assert.equal((await watcher.send('settings',{settings:{handSize:12}})).status,409);
  assert.equal((await host.send('commonSettings',{readyMs:500,graceMs:400})).status,200);
  assert.equal((await host.send('settings',{settings:{handSize:12,seconds:1,carryExtreme:false,penalty:2}})).status,200);
  assert.equal((await host.send('start')).status,200);
  const initial=(await host.state()).round;
  assert.deepEqual(initial.unused,Array.from({length:12},(_,i)=>i+1));
  assert.equal(initial.table.length,1);
  assert.equal(initial.deck,undefined);
  assert.equal(initial.revealed,undefined);
  const act=(player,card,sequence,base=initial,extra={})=>
    player.send('numberCard',{turn:base.turn,card,sequence,...extra},base);
  assert.equal((await act(host,8,1)).code,'numberClosed');
  h.advance(500);
  assert.equal((await act(watcher,8,1)).status,403);
  assert.equal((await act(host,9,1)).status,200);
  assert.equal((await act(host,10,3)).status,200);
  assert.equal((await act(host,7,2)).status,200);
  const who=await watcher.state();
  assert.equal(who.round.own,undefined);
  assert.equal(who.round.unused,undefined);
  assert.equal(who.round.moves,undefined);
  assert.equal(who.roundPlayers.find(p=>p.id==='host').mark,'done');
  const old=await h.req('state',null,watcher.token,{'X-App-Version':'4.1.1'});
  assert.equal(old.state.round,null);
  assert.equal(old.state.numberSettings,undefined);

  const rejoined=await h.join(players[1].name);
  assert.equal((await players[1].get()).status,401);
  players[1]=rejoined;
  const sameAction=crypto.randomUUID();
  const duplicate=await Promise.all([
    act(rejoined,10,1,initial,{id:sameAction}),
    act(rejoined,10,1,initial,{id:sameAction}),
    ...players.slice(2).map((p,index)=>act(p,index+2,1)),
  ]);
  assert.ok(duplicate.every(r=>r.status===200));
  assert.equal((await host.state()).round.phase,'closing');
  assert.equal((await act(host,11,4)).code,'numberClosed');
  h.advance(400);
  const reveal=(await watcher.state()).round;
  assert.equal(reveal.phase,'reveal');
  assert.deepEqual(reveal.revealed.filter(({card})=>card===10).map(({id})=>id),[host.name,rejoined.name]);
  assert.ok(Object.values(reveal.scores).every(value=>value===0));
  h.advance(1000);
  const [a,b]=await Promise.all([host.state(),watcher.state()]);
  assert.equal(a.round.phase,'judgment');
  assert.deepEqual(a.round.scores,b.round.scores);
  assert.equal(a.round.scores.host,-2);
  assert.equal(a.round.scores[rejoined.name],-2);
  assert.equal(a.round.judgment.winner,players[a.round.judgment.total<0 ? 2 : 5].name);

  h.advance(2000);
  const second=(await host.state()).round;
  assert.equal(second.phase,'prepare');
  assert.equal(second.unused.includes(10),false);
  assert.equal((await host.state()).roundPlayers.find(p=>p.id===host.name).mark,null);
  assert.equal(second.table.length,1);
  assert.deepEqual(second.revealedPoints,[initial.table[0],second.table[0]].sort((x,y)=>x-y));
  h.advance(500);
  assert.equal((await act(host,10,1,second)).code,'numberInvalid');
  assert.equal((await act(host,11,2,second)).status,200);
  h.advance(1000);
  assert.equal((await act(host,12,3,second)).status,200);
  h.advance(400);
  assert.equal((await act(host,9,4,second)).code,'numberClosed');
  const timed=(await watcher.state()).round;
  assert.equal(timed.phase,'reveal');
  assert.equal(timed.revealed.find(p=>p.id==='host').card,12);
  assert.ok(timed.revealed.filter(p=>p.id!=='host').every(p=>p.card===1));
});

test('Number Clash final judgment waits before writing one scoped history record and resets for a rematch',async()=>{
  const h=harness();
  const host=await h.join('A'), guest=await h.join('B');
  await host.send('browse',{choice:'number-clash'});
  await host.send('choose',{choice:'number-clash'});
  await host.send('commonSettings',{readyMs:500,graceMs:400});
  await host.send('settings',{settings:{revealMs:750,judgmentMs:750,seconds:null}});
  assert.equal((await host.send('start')).status,200);
  const match=(await host.state()).round.id;
  for (let turn=1;turn<=9;turn++) {
    h.advance(500);
    const current=(await host.state()).round;
    for (const p of [host,guest]) {
      assert.equal((await p.send('numberCard',{turn,card:turn,sequence:1},current)).status,200);
    }
    h.advance(400);
    const reveal=(await host.state()).round;
    assert.equal(reveal.phase,'reveal');
    assert.equal(reveal.table.length,turn);
    h.advance(750);
    assert.equal((await guest.state()).round.phase,'judgment');
    assert.equal((await host.history()).record.length,0);
    h.advance(750);
    await Promise.all([host.state(),guest.state()]);
  }
  const {round}=await host.state();
  assert.equal(round.phase,'result');
  assert.deepEqual(round.ranking,[{id:'A',score:-9,rank:1},{id:'B',score:-9,rank:1}]);
  assert.equal(round.revealed,undefined);
  assert.equal(round.table,undefined);
  const history=(await host.history()).record;
  assert.equal(history.length,1);
  assert.equal(history[0].gameId,'number-clash');
  const {record}=await host.history(match);
  assert.deepEqual(record.settings,{handSize:9,penalty:1,carryExtreme:true});
  assert.deepEqual(record.ranking,round.ranking);
  assert.deepEqual(Object.keys(record).sort(),['id','gameId','endedAt','count','settings','ranking','roster','expiresAt'].sort());
  assert.deepEqual(record.roster.map(p=>[p.id,p.avatarId]),[['A','cat'],['B','cat']]);
  assert.equal((await h.join('B','lemon')).token != null,true);
  const after = await host.state();
  assert.equal(after.players.find(p=>p.id==='B').avatarId,'lemon');
  assert.equal(after.roundPlayers.find(p=>p.id==='B').avatarId,'cat');
  assert.deepEqual((await host.history(round.id)).record.roster,record.roster);
  assert.equal((await h.req('history?game=tier',null,host.token)).record.length,0);
  assert.equal((await host.send('start')).status,200);
  const rematch=(await host.state()).round;
  assert.notEqual(rematch.id,match);
  assert.equal(rematch.turn,1);
  assert.deepEqual(rematch.scores,{A:0,B:0});
  assert.equal(rematch.unused.length,9);
  assert.equal((await host.send('end')).status,200);
  assert.equal((await host.send('lobby')).status,200);
  assert.equal((await host.send('choose',{choice:'number-clash'})).status,200);
  assert.equal((await host.state()).numberSettings.seconds,null);
});


test('player profiles validate and synchronize ten icons independently of player identity',async()=>{
  const h = harness();
  const names = ['A','八文字の表示確認','12345678','😀😀😀😀😀😀😀😀',' a\u0301bcdefgh ','B','C','D','E','F'];
  for (const name of ['', ' ', '123456789','あいうえおかきくけ','😀'.repeat(9),'a\u0000b']) {
    const rejected = await h.req('join',{name,avatarId:'cat'});
    assert.equal(rejected.status,400);
    assert.match(rejected.error,/1〜8文字/);
  }
  for (const avatarId of ['elsewhere','__proto__','constructor',false,null,1]) {
    assert.equal((await h.req('join',{name:'A',avatarId})).status,400);
  }
  const ids = Object.keys(PLAYER_AVATARS);
  const host = await h.join('A',ids[0]);
  for (const [index,avatarId] of ids.entries()) {
    if (index > 0) assert.ok((await h.join(names[index],avatarId)).token);
    const room = await host.state();
    assert.deepEqual(room.players.map(p=>p.avatarId),ids.slice(0,index+1));
  }
  assert.deepEqual((await host.state()).players.map(p=>p.id),names.map(name=>name.trim().normalize('NFC')));
  const duplicate = await h.join('F','cat');
  assert.ok(duplicate.token);
  assert.equal((await host.state()).players.filter(p=>p.avatarId==='cat').length,2);
  assert.equal((await duplicate.send('leave')).status,200);
  assert.ok((await h.join('F','wolf')).token);
  assert.equal((await host.state()).players.find(p=>p.id==='F').avatarId,'wolf');
});

test('reconnect retains an existing long name and restores a missing avatar',async()=>{
  const h = harness();
  const host = await h.join('A','rabbit');
  await h.join('B','lemon');
  await host.send('browse',{choice:'number-clash'});
  await host.send('choose',{choice:'number-clash'});
  assert.equal((await host.send('start')).status,200);
  const legacy = h.raw();
  const oldName = '以前の長い名前のまま';
  legacy.round.ids[1] = legacy.round.players[1].id = legacy.players[1].id = oldName;
  delete legacy.round.avatarIds;
  delete legacy.players[1].avatarId;
  h.sqlite.prepare('UPDATE room SET state=?').run(JSON.stringify(legacy));
  const rejoin = await h.req('join',{name:oldName});
  assert.equal(rejoin.status,200);
  assert.equal(rejoin.state.round.id,legacy.round.id);
  assert.equal(rejoin.state.me,oldName);
  assert.equal(rejoin.state.roundPlayers[1].avatarId,'rabbit');
  const explicit = await h.req('join',{name:oldName,avatarId:'ghost'});
  assert.equal(explicit.status,200);
  assert.equal((await host.state()).roundPlayers[1].avatarId,'ghost');
  assert.equal((await h.req('join',{name:oldName+'別'})).status,400);
});

test('four accepts simultaneous revisions privately and commits one result and one history record',async()=>{
  const h = harness();
  const host = await h.join('A','wolf');
  assert.equal((await host.send('browse',{choice:FOUR})).status,200);
  assert.equal((await host.send('choose',{choice:FOUR})).status,200);
  assert.equal((await host.send('start')).status,409);
  assert.deepEqual((await host.state()).fourSettings,{starter:'A',size:7,seconds:10,dropMs:500});
  let guest = await h.join('B');
  const extras = [];
  for (const name of ['C','D','E']) extras.push(await h.join(name));
  const watcher = extras[2];
  await host.send('participation',{player:watcher.name,spectating:true});
  assert.equal((await watcher.state()).players.find(p=>p.id==='E').spectator,true);
  assert.equal((await host.send('settings',{settings:{starter:'E'}})).status,400);
  assert.equal((await host.send('commonSettings',{readyMs:500,graceMs:400})).status,200);
  assert.equal((await host.send('settings',{settings:{starter:'B',size:9,seconds:1}})).status,200);
  assert.equal((await host.send('start')).status,200);
  const first = (await host.state()).round;
  assert.deepEqual(first.order,['B','C','D','A']);
  assert.equal(first.board.length,9);
  assert.deepEqual(first.pieces,{B:'blue',C:'red',D:'green',A:'yellow'});
  const submit = (p,column,sequence=1,round=first)=>
    p.send('fourColumn',{column,sequence,turn:round.turn},round);
  assert.equal((await submit(host,1)).code,'fourClosed');
  h.advance(500);
  assert.equal((await submit(watcher,1)).status,403);
  assert.equal((await submit(guest,1)).status,200);
  const guestBefore = guest;
  guest = await h.join('B','lemon');
  assert.equal((await guestBefore.get()).status,401);
  assert.deepEqual((await guest.state()).round.own,{column:1,sequence:1});
  assert.equal((await submit(guest,0,3)).status,200);
  assert.equal((await submit(guest,2,2)).status,200);
  const watchState = await watcher.state();
  assert.equal(watchState.round.own,undefined);
  assert.equal(watchState.round.moves,undefined);
  assert.equal(watchState.round.animation,undefined);
  assert.equal(watchState.roundPlayers.find(p=>p.id==='B').mark,'done');
  assert.equal((await h.req('state',null,watcher.token,{'X-App-Version':'5.1.0'})).state.round,null);
  const previousClient = await h.req('state',null,watcher.token,{'X-App-Version':'9.1.2'});
  assert.equal(previousClient.state.round.id,first.id);
  assert.ok((await Promise.all([host,...extras.slice(0,2)].map(p=>submit(p,0)))).every(r=>r.status===200));
  assert.equal((await watcher.state()).round.phase,'closing');
  assert.equal((await submit(guest,3,4)).code,'fourClosed');
  h.advance(400);
  const animation = (await watcher.state()).round;
  assert.equal(animation.phase,'drop');
  assert.deepEqual(animation.animation.drops.map(({id,column,row})=>[id,column,row]),
    [['B',0,8],['C',0,7],['D',0,6],['A',0,5]]);
  assert.equal((await submit(guest,3,4)).code,'fourClosed');
  const animationGuest = await h.join('B','lemon');
  guest = animationGuest;
  assert.deepEqual((await animationGuest.state()).round.board,animation.board);
  h.advance(1999);
  assert.equal((await host.state()).round.phase,'drop');
  h.advance(1);
  const second = await host.state();
  assert.equal(second.round.phase,'prepare');
  assert.equal(second.round.startsAt,animation.animation.until+500);
  assert.deepEqual(second.round.order,['C','D','A','B']);
  assert.ok(second.roundPlayers.every(p=>p.mark===null));
  assert.equal((await submit(guest,3,4)).code,'fourClosed');

  h.advance(499);
  assert.equal((await submit(host,4,1,second.round)).code,'fourClosed');
  h.advance(1);
  assert.equal((await host.state()).round.phase,'select');
  assert.equal((await submit(guest,3,4)).code,'fourClosed');
  h.advance(999);
  assert.equal((await submit(host,4,1,second.round)).status,200);
  h.advance(1);
  assert.equal((await watcher.state()).round.phase,'closing');
  h.advance(399);
  assert.equal((await submit(guest,5,1,second.round)).status,200);
  h.advance(1);
  const [late,watch] = await Promise.all([submit(host,6,2,second.round),watcher.state()]);
  assert.equal(late.code,'fourClosed');
  assert.equal(watch.round.phase,'drop');
  assert.equal(watch.round.animation.drops.length,4);
  assert.equal(watch.round.animation.drops.find(drop=>drop.id==='A').column,4);
  assert.equal(watch.round.animation.drops.find(drop=>drop.id==='B').column,5);
  assert.deepEqual((await host.state()).round,watch.round);
  h.advance(2500);

  // A controlled late-game board makes the final request exercise the real D1 history path.
  const raw = h.raw();
  raw.round.board = Array.from({length:9},()=>Array(9).fill(null));
  for (let r=6;r<=8;r++) raw.round.board[r][0] = 'green';
  h.sqlite.prepare('UPDATE room SET state=? WHERE id=1').run(JSON.stringify(raw));
  const finalTurn = (await host.state()).round;
  assert.equal(finalTurn.order[0],'D');
  const players = [host,guest,...extras.slice(0,2)];
  assert.ok((await Promise.all(players.map(p=>submit(p,p.name==='D' ? 0 : 1,1,finalTurn))))
    .every(r=>r.status===200));
  h.advance(400);
  const finalDrop = (await host.state()).round;
  assert.equal(finalDrop.animation.drops.length,1);
  assert.equal(finalDrop.outcome.winner,'D');
  assert.equal((await host.history()).record.length,0);
  h.advance(500);
  const [result,observer] = await Promise.all([host.state(),watcher.state()]);
  assert.equal(result.round.phase,'result');
  assert.deepEqual(result.round,observer.round);
  const records = (await host.history()).record;
  assert.equal(records.length,1);
  const {record} = await host.history(finalTurn.id);
  assert.deepEqual(record.board,result.round.board);
  assert.deepEqual(record.pieces,first.pieces);
  assert.deepEqual(record.line,result.round.outcome.line);
  assert.equal(record.winner,'D');
  assert.equal(record.settings.starter,'B');
  assert.equal(record.roster.find(p=>p.id==='B').avatarId,'cat');
  assert.equal(record.animation,undefined);
  assert.equal((await h.req('history?game=tier',null,host.token)).record.length,0);
  assert.equal((await h.req('history/'+finalTurn.id,null,host.token,{'X-App-Version':'5.1.0'})).status,409);
});

test('four resets starter on roster changes and advances without a departed player in unlimited mode',async()=>{
  const h = harness();
  const host = await h.join('A');
  const guest = await h.join('B');
  await host.send('browse',{choice:FOUR});
  await host.send('choose',{choice:FOUR});
  await host.send('commonSettings',{readyMs:500});
  await host.send('settings',{settings:{starter:'B',seconds:null}});
  const extra = await h.join('C');
  assert.equal((await host.state()).fourSettings.starter,'A');
  await host.send('settings',{settings:{starter:'C'}});
  await guest.send('leave');
  assert.equal((await host.state()).fourSettings.starter,'A');

  await host.send('settings',{settings:{starter:'C'}});
  // Make a shuffle deterministic without changing global randomness for the rest of the suite.
  const random = Math.random;
  try {
    Math.random = ()=>0;
    await host.send('shuffle');
  } finally {
    Math.random = random;
  }
  let s = await host.state();
  assert.deepEqual(s.players.map(p=>p.id),['C','A']);
  assert.equal(s.fourSettings.starter,'C');
  assert.equal(Object.hasOwn(h.raw().fourSettings,'starter'),false);
  assert.equal((await host.send('start')).status,200);
  h.advance(500);
  s = await host.state();
  await host.send('fourColumn',{turn:1,column:0,sequence:1},s.round);
  assert.equal((await host.state()).round.phase,'select');
  await extra.send('leave');
  assert.equal((await host.state()).round.phase,'closing');
  h.advance(800);
  assert.equal((await host.state()).round.phase,'drop');
});

test('room timing settings default when absent and apply independently of game settings',async()=>{
  const h = harness();
  const host = await h.join('Host');
  const guest = await h.join('Guest');
  const legacy = h.raw();
  legacy.common = {historyMinutes:60};
  legacy.battleSettings = {readyMs:3000,graceMs:2000,seconds:5};
  legacy.fourSettings = {readyMs:500,size:6};
  h.sqlite.prepare('UPDATE room SET state=?').run(JSON.stringify(legacy));
  assert.deepEqual((await host.state()).common,{historyMinutes:60,...TURN_GRACE_DEFAULTS});
  assert.equal(h.raw().battleSettings.readyMs,undefined);
  assert.equal(h.raw().battleSettings.graceMs,undefined);
  assert.equal(h.raw().fourSettings.readyMs,undefined);

  assert.equal((await guest.send('commonSettings',{readyMs:750,graceMs:600})).status,409);
  assert.equal((await host.send('commonSettings',{readyMs:751,graceMs:600})).status,400);
  assert.equal((await host.send('commonSettings',{readyMs:750,graceMs:'600'})).status,400);
  assert.equal((await host.state()).common.graceMs,800);
  const timing = {readyMs:750,graceMs:600};
  const common = {historyMinutes:60,...timing};
  assert.equal((await host.send('commonSettings',timing)).status,200);

  for (const [game,seconds,detail] of [
    [BATTLE,3,{resultMs:750}],
    [JOB_BATTLE,5,{resultMs:1250}],
    [NUMBER_CLASH,15,{revealMs:1250,judgmentMs:2500}],
    [FOUR,null,{dropMs:300}],
  ]) {
    assert.equal((await host.send('browse',{choice:game})).status,200);
    assert.equal((await host.send('choose',{choice:game})).status,200);
    assert.deepEqual((await guest.state()).common,common);
    assert.equal((await host.send('settings',{settings:timing})).status,400);
    const settings = {seconds,...detail};
    assert.equal((await host.send('settings',{settings})).status,200);
    let started = await host.send('start');
    assert.equal(started.status,200);
    assert.equal((await host.send('commonSettings',{readyMs:1000})).status,409);
    assert.deepEqual(h.raw().round.timing,timing);
    assert.deepEqual((await guest.state()).common,common);
    if (game === JOB_BATTLE) {
      for (const player of [host,guest]) {
        const {jobDraft} = (await player.state()).round;
        started = await player.send('battleJob',{job:jobDraft.candidates[0]});
        assert.equal(started.status,200);
      }
    }
    const {round} = started.state;
    assert.equal(round.startsAt - started.at,750);
    assert.equal(round.endsAt,seconds === null ? null : round.startsAt + seconds * 1000);
    for (const [key,value] of Object.entries(settings)) assert.equal(round.settings[key],value);
    assert.equal(round.settings.readyMs,undefined);
    assert.equal((await host.send('lobby')).status,200);
    assert.deepEqual((await host.state()).common,common);
  }
  const raw = h.raw();
  assert.equal(raw.battleSettings.resultMs,750);
  assert.equal(raw.jobBattleSettings.resultMs,1250);
  assert.equal(raw.numberSettings.judgmentMs,2500);
  assert.equal(raw.fourSettings.dropMs,300);
  await host.send('leave');
  await guest.send('leave');
  assert.deepEqual((await (await h.join('Next')).state()).common,common);
});

async function wolfRoom(h,options = {}) {
  const people = [];
  for (const name of ['A','B','C','D']) people.push(await h.join(name));
  const [host] = people;
  assert.equal((await host.send('browse',{choice:WEREWOLF})).status,200);
  assert.equal((await host.send('choose',{choice:WEREWOLF})).status,200);
  const settings = {firstAttack:false,firstExecution:true,publicVotes:false,firstWhite:true,
    discussionSeconds:null,nightSeconds:null,voteSeconds:5,resultSeconds:null,...options};
  assert.equal((await host.send('settings',{settings})).status,200);
  return {host,people};
}

const wolfOperation = (p,s,type,fields = {}) => p.send(type,{phase:s.round.phase,turn:s.round.clock.turn,...fields});
const wolfPayload = (s,type,fields = {}) => ({
  id:crypto.randomUUID(),type,scope:s.scope,game:s.game,round:s.round.id,version:s.round.version,
  phase:s.round.phase,turn:s.round.clock.turn,...fields,
});

async function wolfExecution(h,host,people) {
  h.advance(1000);
  const night = await host.state();
  await Promise.all(people.map(p=>p.send('wolfReveal')));
  await Promise.all(people.map(p=>wolfOperation(p,night,'wolfNightAction',
    {target:p===host?'B':'A'}).then(result=>assert.equal(result.status,200))));
  await Promise.all(people.map(p=>wolfOperation(p,night,'wolfDone').then(result=>assert.equal(result.status,200))));
  h.advance(800);
  const day = await host.state();
  assert.equal(day.round.phase,'discussion');
  assert.equal((await wolfOperation(host,day,'wolfDiscussion',{operation:'end'})).status,200);
  h.advance(1000);
  const vote = await host.state();
  const wolf = Object.entries(h.raw().round.roles).find(([,role])=>role==='wolf')[0];
  await Promise.all(people.map(p=>wolfOperation(p,vote,'wolfVote',{target:p.name===wolf?(wolf==='A'?'B':'A'):wolf})
    .then(result=>assert.equal(result.status,200))));
  h.advance(800);
  const result = await host.state();
  assert.equal(result.round.phase,'voteResult');
  assert.equal(result.round.voteResult.executed,wolf);
  assert.equal(result.round.voteResult.ballots,undefined);
  return result;
}

test('werewolf API protects unrevealed seats and secrets through simultaneous actions and reconnect',async()=>{
  const h = harness();
  const {host,people} = await wolfRoom(h,{firstWhite:false});
  assert.equal((await people[1].send('start')).status,409);
  assert.equal((await host.send('start')).status,200);
  const state = await host.state();
  assert.equal(state.round.apparent,null);
  assert.equal(state.round.intent,undefined);
  assert.equal(state.round.roles,undefined);
  const observer = await h.join('Observer');
  assert.equal((await observer.state()).round.participant,false);
  assert.equal((await observer.send('wolfReveal')).status,409);
  const old = await h.req('state',null,host.token,{'X-App-Version':'6.1.1'});
  assert.equal(old.state.round,null);
  assert.equal(old.state.wolfSettings,undefined);

  const seer = people.find(p=>h.raw().round.roles[p.name]==='seer');
  const other = people.find(p=>p!==seer && p!==host);
  assert.equal((await h.join(seer.name)).status,403);
  assert.equal((await seer.send('wolfReveal')).status,200);
  h.advance(1000);
  const night = await seer.state();
  assert.equal(night.round.intent.kind,'divine');
  assert.equal((await wolfOperation(other,night,'wolfNightAction',{target:seer.name})).status,409);
  const first = wolfPayload(night,'wolfNightAction',{target:other.name});
  const alternate = wolfPayload(night,'wolfNightAction',{target:night.round.intent.targets.find(name=>name!==other.name)});
  const submissions = await Promise.all([h.req('action',first,seer.token),h.req('action',alternate,seer.token)]);
  assert.deepEqual(submissions.map(result=>result.status).sort(),[200,409]);
  const accepted = submissions.find(result=>result.status===200);
  assert.match(accepted.state.round.action.text,/人狼/);
  assert.ok(!accepted.state.round.done.includes(seer.name));
  for (const p of [observer,other,...(host===seer?[]:[host])]) {
    const view = (await p.state()).round;
    assert.equal(view.action,undefined);
    assert.equal(view.logs.some(l=>l.private),false);
  }
  const resumed = await h.join(seer.name,'cat',seer.token);
  assert.equal((await seer.get()).status,401);
  const restored = await resumed.state();
  assert.equal(restored.round.action.text,accepted.state.round.action.text);
  assert.equal((await wolfOperation(resumed,restored,'wolfDone')).status,200);
  assert.equal((await wolfOperation(resumed,restored,'wolfDone')).status,409);
  const leave = await wolfOperation(resumed,restored,'leave');
  assert.equal(leave.status,200);
  assert.equal((await h.join(resumed.name)).status,403);
  const reentered = await h.join(resumed.name,'cat',resumed.token);
  assert.ok((await reentered.state()).round.done.includes(seer.name));
  const recoveredAfterLostResponse = await h.join(seer.name,'cat',seer.token);
  assert.ok((await recoveredAfterLostResponse.state()).round.done.includes(seer.name));
  assert.equal((await reentered.get()).status,401);
});

test('werewolf finalizes once, retains cumulative points across matches, and resets only the selected data',async()=>{
  const h = harness();
  const {host,people} = await wolfRoom(h,{citizenPoints:4});
  assert.equal((await host.send('start')).status,200);
  assert.equal((await host.send('resetWolfPoints')).status,409);
  const first = await wolfExecution(h,host,people);
  const next = wolfPayload(first,'wolfNext');
  const finished = await Promise.all([h.req('action',next,host.token),h.req('action',next,host.token)]);
  assert.deepEqual(finished.map(response=>response.status),[200,200]);
  const r = finished[0].state.round;
  assert.equal(r.winner,'citizen');
  assert.equal(Object.values(r.scores).filter(p=>p.earned===4).length,3);
  const firstHistory = (await host.history(r.id)).record;
  assert.deepEqual(firstHistory.scores,r.scores);
  assert.equal(firstHistory.settings.citizenPoints,4);
  for (const key of ['logs','voteResult','ballots','actions','confirmed']) assert.equal(firstHistory[key],undefined);
  assert.equal((await host.history()).record.length,1);

  assert.equal((await host.send('start')).status,200);
  const second = await wolfExecution(h,host,people);
  const after = (await wolfOperation(host,second,'wolfNext')).state.round;
  for (const p of people) assert.equal(after.scores[p.name].total,r.scores[p.name].total+after.scores[p.name].earned);
  assert.equal((await people[1].send('resetWolfHistory')).status,403);
  assert.equal((await host.send('resetWolfPoints')).status,200);
  assert.equal(h.raw().wolfTotals,undefined);
  assert.deepEqual((await host.history(r.id)).record.scores,r.scores);
  assert.equal((await host.history()).record.length,2);
  assert.equal((await host.send('resetWolfHistory')).status,200);
  assert.equal((await host.history()).record.length,0);
});

test('werewolf history expiry preserves active totals during a competing new finish, then clears them after the last expiry',async()=>{
  const h = harness();
  const {host,people} = await wolfRoom(h);
  assert.equal((await host.send('commonSettings',{minutes:30})).status,200);
  assert.equal((await host.send('start')).status,200);
  const first = await wolfExecution(h,host,people);
  const finished = (await wolfOperation(host,first,'wolfNext')).state.round;
  const firstTotals = {...h.raw().wolfTotals};
  assert.equal((await host.send('start')).status,200);
  const second = await wolfExecution(h,host,people);
  function makeOld(ms) {
    const state = h.raw();
    for (const player of state.players) player.seen += ms;
    h.sqlite.prepare('UPDATE room SET revision=revision+1,state=? WHERE id=1').run(JSON.stringify(state));
    h.advance(ms);
  }
  makeOld(30*60*1000);
  const [history,response] = await Promise.all([host.history(finished.id),wolfOperation(host,second,'wolfNext')]);
  assert.equal(history.status,404);
  assert.equal(response.status,200);
  const newResult = response.state.round;
  for (const p of people) assert.equal(h.raw().wolfTotals[p.name],firstTotals[p.name]+newResult.scores[p.name].earned);
  assert.equal((await host.history()).record.length,1);
  makeOld(30*60*1000);
  assert.equal((await host.history()).record.length,0);
  assert.equal(h.raw().wolfTotals,undefined);
  assert.equal((await host.send('start')).status,200);
  assert.equal((await host.send('end')).status,200);
  assert.equal((await host.history()).record.length,0);
  assert.equal(h.raw().wolfTotals,undefined);
});

test('battle memory keeps hidden cards private and resolves retries, traps, reconnect, history and rematches',async()=>{
  const h = harness();
  const a = await h.join('Alpha');
  const b = await h.join('Beta');
  const c = await h.join('Gamma');
  await a.send('browse',{choice:MEMORY_BATTLE});
  await a.send('choose',{choice:MEMORY_BATTLE});
  const settings = {size:6,chain:false,seconds:null,trapDamage:20};
  assert.equal((await b.send('settings',{settings})).status,409);
  assert.equal((await a.send('settings',{settings})).status,200);
  assert.equal((await a.send('start')).status,200);
  const spectator = await h.join('Watcher');
  const stored = h.raw();
  const {id} = stored.round;
  stored.round.board.splice(0,8,50,50,50,50,30,100,100,60);
  h.sqlite.prepare('UPDATE room SET state=?').run(JSON.stringify(stored));
  h.advance(1800);
  const base = (await a.state()).round;
  assert.equal(base.board.length,36);
  assert.ok(base.board.every(card=>card===null));
  assert.equal(base.finalBoard,undefined);
  assert.equal(base.actor,'Alpha');
  assert.equal(base.endsAt,null);
  assert.deepEqual(base,(await spectator.state()).round);

  const request = {id:crypto.randomUUID(),type:'memoryCard',game:MEMORY_BATTLE,scope:id,round:id,
    turn:base.turn,step:0,index:0};
  assert.equal((await h.req('action',request,spectator.token)).status,403);
  assert.equal((await h.req('action',request,b.token)).code,'memoryClosed');
  const submissions = await Promise.all([
    h.req('action',request,a.token),
    h.req('action',request,a.token),
    h.req('action',{...request,id:crypto.randomUUID(),index:1},a.token),
  ]);
  assert.equal(submissions[0].status,200);
  assert.equal(submissions[1].status,200);
  assert.equal(submissions[2].code,'memoryClosed');
  assert.deepEqual((await b.state()).round.board.slice(0,3),[50,null,null]);
  assert.equal((await a.send('memoryCard',{index:0,turn:base.turn,step:1})).status,400);
  const restored = await h.join('Alpha');
  assert.equal((await a.get()).status,401);
  assert.deepEqual((await restored.state()).round.board.slice(0,3),[50,null,null]);
  assert.equal((await restored.send('memoryCard',{index:1,turn:base.turn,step:1})).status,200);
  assert.deepEqual((await spectator.state()).round.hp,{Alpha:100,Beta:50,Gamma:50});
  h.advance(2500);
  const flip = async (player,index)=>{
    const r = (await player.state()).round;
    return player.send('memoryCard',{index,turn:r.turn,step:r.step});
  };
  assert.equal((await flip(b,2)).status,200);
  assert.equal((await flip(b,3)).status,200);
  h.advance(2500);
  const eliminated = (await c.state()).round;
  assert.equal(eliminated.actor,'Gamma');
  assert.equal(eliminated.hp.Gamma,0);
  assert.ok(eliminated.board.every(card=>card===null));
  assert.equal((await flip(c,7)).status,200);
  assert.equal(h.raw().round.board[7],'trap');
  for (const player of [restored,b,c,spectator]) {
    const view = (await player.state()).round;
    assert.ok(view.board.every(card=>card===null));
    assert.equal(view.actor,'Alpha');
    assert.equal(view.effect,null);
  }
  h.advance(1000);
  assert.equal((await flip(restored,4)).status,200);
  assert.equal((await flip(restored,7)).status,200);
  const trap = (await b.state()).round;
  assert.equal(trap.board[7],'trap');
  assert.equal(trap.hp.Alpha,30);
  h.advance(2500);
  assert.equal((await flip(b,5)).status,200);
  const decisiveBoard = h.raw().round.board;
  assert.equal((await flip(b,6)).status,200);
  const ending = (await spectator.state()).round;
  assert.equal(ending.phase,'reveal');
  assert.deepEqual(ending.finalBoard.board,decisiveBoard);
  assert.deepEqual(ending.finalBoard.highlight,[5,6]);
  assert.equal(ending.finalBoard.winner,'Beta');
  assert.deepEqual(ending.finalBoard.players.map(({id,hp})=>[id,hp]),[['Alpha',0],['Beta',50],['Gamma',0]]);
  assert.equal((await b.send('memoryCard',{index:1,turn:ending.turn,step:ending.step})).code,'memoryClosed');
  const lateWatcher = await h.join('Late');
  assert.deepEqual((await lateWatcher.state()).round.finalBoard,ending.finalBoard);
  await lateWatcher.send('leave');
  h.advance(1100);

  const results = await Promise.all([restored.state(),b.state(),c.state(),spectator.state()]);
  for (const state of results) {
    assert.equal(state.playing,false);
    assert.equal(state.round.winner,'Beta');
    assert.deepEqual(state.round.finalBoard,ending.finalBoard);
    assert.deepEqual(state.round.ranking,[
      {id:'Beta',hp:50,rank:1},{id:'Alpha',hp:0,rank:2},{id:'Gamma',hp:0,rank:3},
    ]);
  }
  assert.equal(h.sqlite.prepare('SELECT COUNT(*) AS count FROM round_history').get().count,1);
  const detail = (await spectator.history(id)).record;
  assert.deepEqual(detail.ranking,results[0].round.ranking);
  assert.equal(detail.settings.size,6);
  assert.deepEqual(detail.roster.map(player=>player.id),['Alpha','Beta','Gamma']);
  assert.equal(detail.board,undefined);
  assert.deepEqual(detail.finalBoard,ending.finalBoard);
  const oldHeaders = {'X-App-Version':'7.0.0'};
  const oldState = (await h.req('state',null,spectator.token,oldHeaders)).state;
  assert.equal(oldState.game,null);
  assert.equal(oldState.roundPlayers,undefined);
  assert.equal((await h.req('history?game=all',null,spectator.token,oldHeaders)).code,'updateRequired');
  assert.equal((await h.req('history/'+id,null,spectator.token,oldHeaders)).code,'updateRequired');
  const replay = (await restored.send('start')).state;
  assert.notEqual(replay.round.id,id);
  assert.equal(replay.roundPlayers.length,4);
  assert.equal(replay.memorySettings.size,6);
  assert.equal(replay.round.hp.Gamma,100);
  assert.equal(replay.round.finalBoard,undefined);
});

test('battle memory accepts an in-flight second flip only within the shared deadline grace',async()=>{
  const h = harness();
  const host = await h.join('Host');
  const guest = await h.join('Guest');
  await host.send('browse',{choice:MEMORY_BATTLE});
  await host.send('choose',{choice:MEMORY_BATTLE});
  await host.send('settings',{settings:{hp:50,seconds:1,chain:false}});
  for (const offset of [TURN_GRACE_DEFAULTS.graceMs,TURN_GRACE_DEFAULTS.graceMs-1]) {
    await host.send('start');
    const stored = h.raw();
    stored.round.board.fill(100);
    h.sqlite.prepare('UPDATE room SET state=?').run(JSON.stringify(stored));
    h.advance(stored.round.settings.dealMs+TURN_GRACE_DEFAULTS.readyMs);
    const {turn} = (await host.state()).round;
    assert.equal((await host.send('memoryCard',{turn,step:0,index:0})).status,200);
    h.advance(1000+offset);
    const [attempt] = await Promise.all([
      host.send('memoryCard',{turn,step:1,index:1}), guest.get(),
    ]);
    if (offset===TURN_GRACE_DEFAULTS.graceMs) {
      assert.equal(attempt.code,'memoryClosed');
      assert.ok((await guest.state()).round.board.every(value=>value===null));
      assert.equal(h.raw().round.hp.Guest,50);
      await host.send('end');
    } else {
      assert.equal(attempt.status,200);
      assert.equal(h.raw().round.hp.Guest,0);
      h.advance(stored.round.settings.revealMs);
      assert.equal((await guest.state()).round.winner,'Host');
    }
  }
});

test('advanced battle memory isolates settings, private information and results across independent connections',async()=>{
  const h = harness();
  let host = await h.join('Host');
  const guest = await h.join('Guest');
  const choose = async choice=>{
    assert.equal((await host.send('browse',{choice})).status,200);
    return (await host.send('choose',{choice})).state;
  };
  const standard = await choose(MEMORY_BATTLE);
  assert.equal(standard.memorySettings.hp,100);
  await host.send('settings',{settings:{hp:250}});
  await host.send('lobby');
  const advanced = await choose(ADVANCED_MEMORY_BATTLE);
  assert.deepEqual(advanced.memorySettings,{...standard.memorySettings,hp:150});
  assert.equal((await host.send('settings',{settings:{hp:500,seconds:null}})).status,200);
  assert.equal((await host.send('start')).status,200);
  const watcher = await h.join('Watcher');
  const stored = h.raw();
  const {id} = stored.round;
  stored.round.board.splice(0,9,10,10,'trap',50,50,20,100,100,100);
  h.sqlite.prepare('UPDATE room SET state=?').run(JSON.stringify(stored));

  const flip = async (player,index)=>{
    const base = (await player.state()).round;
    return player.send('memoryCard',{index,turn:base.turn,step:base.step},base);
  };
  const nextBonus = async value=>{
    h.advance(1000);
    const prepared = (await host.state()).round;
    assert.equal(prepared.bonus.value,value);
    assert.equal(prepared.phase,'prepare');
    assert.equal(prepared.endsAt,null);
    h.advance(TURN_GRACE_DEFAULTS.readyMs);
  };
  const nextChallenge = async()=>{
    h.advance(2250);
    assert.equal((await host.state()).round.phase,'select');
  };

  h.advance(stored.round.settings.dealMs+TURN_GRACE_DEFAULTS.readyMs);
  assert.equal((await flip(host,0)).status,200);
  const previousFlip = (await host.state()).round;
  assert.equal((await flip(host,1)).status,200);
  await nextBonus(10);
  assert.equal((await host.send('memoryCard',{index:2,turn:previousFlip.turn,step:previousFlip.step})).code,'memoryClosed');
  assert.equal((await flip(watcher,2)).status,403);
  assert.equal((await flip(guest,2)).code,'memoryClosed');

  const peek = (await flip(host,2)).state.round;
  assert.deepEqual(peek.peek,{index:2,card:'trap'});
  const old = host;
  host = await h.join('Host');
  assert.equal((await old.get()).status,401);
  assert.deepEqual((await host.state()).round.peek,peek.peek);
  for (const client of [guest,watcher]) {
    const view = (await client.state()).round;
    assert.equal(view.peek,undefined);
    assert.equal(view.board[2],null);
    assert.deepEqual(view.hp,{Host:500,Guest:490});
  }
  await nextChallenge();
  assert.equal((await flip(host,3)).status,200);
  assert.equal((await flip(host,4)).status,200);
  await nextBonus(50);
  const swap = (await host.state()).round;
  const request = {id:crypto.randomUUID(),type:'memoryCard',game:ADVANCED_MEMORY_BATTLE,scope:id,round:id,
    turn:swap.turn,step:swap.step,index:2};
  const accepted = await Promise.all([
    h.req('action',request,host.token),
    h.req('action',request,host.token),
    h.req('action',{...request,id:crypto.randomUUID(),index:5},host.token),
  ]);
  assert.deepEqual(accepted.map(reply=>reply.status),[200,200,409]);
  host = await h.join('Host');
  assert.equal((await host.state()).round.bonus.first,2);
  for (const client of [guest,watcher]) {
    const view = (await client.state()).round;
    assert.deepEqual(view.bonus,{value:50});
    assert.equal(view.step,0);
    assert.deepEqual(view.board.slice(2,6),[null,50,50,null]);
  }
  assert.equal((await flip(host,2)).status,400);
  assert.equal((await flip(host,5)).status,200);
  assert.deepEqual(h.raw().round.board.slice(2,6),[20,50,50,'trap']);
  assert.deepEqual((await watcher.state()).round.board.slice(2,6),[null,50,50,null]);
  await nextChallenge();
  assert.equal((await flip(host,6)).status,200);
  assert.equal((await flip(host,7)).status,200);
  await nextBonus(100);
  const decisiveBoard = h.raw().round.board;
  assert.equal((await flip(host,8)).state.round.effect.specialWin,true);
  const ending = (await watcher.state()).round;
  assert.equal(ending.board[8],100);
  assert.deepEqual(ending.finalBoard.board,decisiveBoard);
  assert.deepEqual(ending.finalBoard.highlight,[6,7,8]);
  assert.equal(ending.finalBoard.specialWin,true);
  h.advance(1000);
  const states = await Promise.all([host.state(),guest.state(),watcher.state()]);
  for (const view of states) {
    assert.equal(view.playing,false);
    assert.equal(view.round.specialWin,true);
    assert.deepEqual(view.round.ranking,[{id:'Host',hp:500,rank:1},{id:'Guest',hp:340,rank:2}]);
  }
  const history = (await watcher.history(id)).record;
  assert.equal(history.gameId,ADVANCED_MEMORY_BATTLE);
  assert.equal(history.specialWin,true);
  assert.deepEqual(history.ranking,states[0].round.ranking);
  assert.equal(history.peek,undefined);
  assert.equal(history.board,undefined);
  assert.deepEqual(history.finalBoard,ending.finalBoard);
  assert.equal(h.sqlite.prepare('SELECT COUNT(*) AS count FROM round_history').get().count,1);
  const legacy = {'X-App-Version':'8.0.0'};
  assert.equal((await h.req('state',null,guest.token,legacy)).state.round,null);
  assert.equal((await h.req('history?game=all',null,guest.token,legacy)).code,'updateRequired');
  assert.equal((await h.req('history/'+id,null,guest.token,legacy)).code,'updateRequired');
  await host.send('lobby');
  assert.equal((await choose(MEMORY_BATTLE)).memorySettings.hp,250);
  assert.deepEqual((await host.history()).record,[]);
  await host.send('lobby');
  assert.equal((await choose(ADVANCED_MEMORY_BATTLE)).memorySettings.hp,500);
});

async function blackWhiteWar(settings = {}) {
  const h = harness();
  const host = await h.join('先住','rabbit');
  const guest = await h.join('後住','wolf');
  const viewer = await h.join('観戦');
  await host.send('browse',{choice:BLACK_WHITE_WAR});
  await host.send('choose',{choice:BLACK_WHITE_WAR});
  assert.match((await host.state()).startProblem,/2人専用/);
  assert.equal((await host.send('start')).status,409);
  assert.equal((await host.send('participation',{player:viewer.name,spectating:true})).status,200);
  assert.deepEqual((await host.state()).warSettings,
    {mode:'alternate',oppositeOnly:false,seconds:20,revealMs:500,judgmentMs:1500});
  assert.equal((await guest.send('settings',{settings:{seconds:null}})).status,409);
  assert.equal((await host.send('settings',{settings:{revealMs:4}})).status,400);
  assert.equal((await host.send('settings',{settings})).status,200);
  assert.equal((await host.send('start')).status,200);
  const fields = round=>({turn:round.turn,stage:round.stage,number:round.number});
  const play = (player,round,card)=>player.send('warCard',{...fields(round),card},round);
  return {...h,host,guest,viewer,play,fields};
}

test('sealed white and black war confirms once, publishes only colors, reveals eight rounds and stores one matching history',async()=>{
  const h = await blackWhiteWar({mode:'sealed',oppositeOnly:true,seconds:null});
  const {host,guest,viewer,play,fields} = h;
  const opening = (await host.state()).round;
  assert.deepEqual(opening.ids,[host.name,guest.name]);
  assert.equal(opening.settings.oppositeOnly,true);
  assert.equal((await viewer.state()).players.find(p=>p.id===viewer.name).spectator,true);
  const entrant = await h.join('途中入室');
  const role = s=>s.players.find(p=>p.id===entrant.name).participation;
  assert.equal(role(await entrant.state()),'entrant');
  assert.equal((await play(host,opening,1)).code,'warClosed');
  const legacy = await h.req('state',null,viewer.token,{'X-App-Version':'9.2.0'});
  assert.equal(legacy.state.game,null);
  assert.equal(legacy.state.round,null);
  assert.equal(legacy.version,VERSION);

  const guestCards = [8,3,2,5,4,7,6,1];
  for (const [i,hostCard] of [1,2,3,4,5,6,7,8].entries()) {
    h.advance(1000);
    const baseline = (await viewer.state()).round;
    assert.equal(baseline.number,i+1);
    assert.equal(baseline.own,undefined);
    assert.equal(baseline.unused,undefined);
    assert.equal(baseline.legal,undefined);
    assert.equal((await play(viewer,baseline,hostCard)).status,403);
    const guestCard = guestCards[i];
    if (i === 0) {
      const state = await host.state();
      const command = {id:crypto.randomUUID(),scope:state.scope,game:state.game,round:baseline.id,version:baseline.version,
        type:'warCard',...fields(baseline),card:hostCard};
      assert.equal((await h.req('action',command,host.token)).status,200);
      assert.equal((await h.req('action',command,host.token)).status,200);
      assert.equal((await play(host,baseline,2)).status,409);
      for (const p of [guest,viewer]) {
        const hidden = (await p.state()).round;
        assert.deepEqual(hidden.colors,[null,null]);
        assert.deepEqual(hidden.remaining,baseline.remaining);
        assert.deepEqual(hidden.done,[host.name]);
        assert.ok(!JSON.stringify(hidden).includes('special'));
        assert.equal(hidden.rounds,undefined);
      }
      assert.equal((await host.state()).round.own,1);
      assert.equal((await play(guest,baseline,guestCard)).status,200);
    } else {
      assert.equal((await play(host,{...baseline,number:i},hostCard)).status,409);
      const confirmed = await Promise.all([play(host,baseline,hostCard),play(guest,baseline,guestCard)]);
      assert.deepEqual(confirmed.map(entry=>entry.code ?? entry.status),[200,200]);
    }
    const closing = (await viewer.state()).round;
    assert.equal(closing.phase,'closing');
    assert.deepEqual(closing.remaining,baseline.remaining);
    assert.deepEqual(closing.colors,[null,null]);
    h.advance(800);
    const reveal = (await viewer.state()).round;
    assert.deepEqual(reveal.colors,[hostCard,guestCard].map(card=>card % 2 ? 'black' : 'white'));
    assert.equal(reveal.phase,'reveal');
    assert.deepEqual(reveal.wins,baseline.wins);
    assert.equal(reveal.judgment,undefined);
    h.advance(500);
    const judgment = (await viewer.state()).round;
    assert.equal(judgment.phase,'judgment');
    assert.equal(judgment.wins[0]+judgment.wins[1]+judgment.draws,i+1);
    assert.equal(judgment.rounds,undefined);
    assert.equal(judgment.outcome,undefined);
    assert.equal((await viewer.history()).record.length,0);
    h.advance(1500);
    if (i < 7) await viewer.state();
  }

  const finals = await Promise.all([host,guest,viewer].map(p=>p.state()));
  assert.deepEqual(finals[0].round,finals[1].round);
  assert.deepEqual(finals[0].round,finals[2].round);
  const result = finals[0].round;
  assert.equal(result.phase,'result');
  assert.equal(result.rounds.length,8);
  assert.deepEqual(result.rounds.filter(r=>r.special).map(r=>r.cards),[[1,8],[8,1]]);
  assert.equal((await viewer.history()).record.length,1);
  const history = (await viewer.history(result.id)).record;
  assert.deepEqual(history.rounds,result.rounds);
  assert.deepEqual(history.outcome,result.outcome);
  assert.deepEqual(history.settings,result.settings);
  assert.deepEqual(history.roster.map(p=>p.avatarId),['rabbit','wolf']);
  assert.equal(role(finals[0]),'player');
  assert.equal(finals[0].players.find(p=>p.id===viewer.name).participation,'spectator');
  assert.match(finals[0].startProblem,/1人を観戦者/);
  assert.equal((await host.send('start')).status,409);
  assert.equal((await host.send('participation',{player:entrant.name,spectating:true})).status,200);
  assert.equal((await host.send('swapPlayers',{player:guest.name,other:viewer.name})).status,200);
  assert.deepEqual((await viewer.state()).round,result);
  assert.deepEqual((await viewer.history(result.id)).record,history);
  assert.equal((await host.send('start')).status,200);
  const rematch = (await host.state()).round;
  assert.notEqual(rematch.id,result.id);
  assert.equal(rematch.number,1);
  assert.equal((await play(host,opening,1)).status,409);
  assert.equal((await viewer.history()).record.length,1);
});

test('white and black war accepts packets in deadline grace, waits for a disconnected seat, and resumes or fills a departure',async()=>{
  const {host,guest,viewer,play,...h} = await blackWhiteWar({mode:'sealed',seconds:1});
  const base = (await viewer.state()).round;
  h.advance(2000);
  assert.equal((await play(host,base,8)).status,200);
  h.advance(800);
  assert.equal((await play(guest,base,2)).code,'warClosed');
  assert.equal((await host.state()).round.own,8);
  h.advance(500);
  await viewer.state();
  h.advance(1500);
  await viewer.state();
  await host.send('end');
  await host.send('settings',{settings:{seconds:null}});
  await host.send('start');
  h.advance(16_000);
  const grace = (await host.state()).round;
  assert.equal(grace.phase,'select');
  assert.deepEqual(grace.done,[]);
  const resumed = await h.join(guest.name);
  assert.equal((await guest.get()).status,401);
  assert.equal((await play(resumed,grace,3)).status,200);
  assert.equal((await play(host,grace,2)).status,200);
  h.advance(800);
  await host.state();
  h.advance(500);
  await host.state();
  h.advance(1500);
  await host.state();
  await resumed.send('leave');
  h.advance(1000);
  const departed = (await host.state()).round;
  assert.equal(departed.phase,'select');
  assert.equal(departed.number,2);
  assert.deepEqual(departed.done,[guest.name]);
  assert.deepEqual(departed.colors,[null,null]);
  const restored = await h.join(guest.name);
  assert.ok(restored.token);
  const restoredRound = (await restored.state()).round;
  assert.ok(restoredRound.own && restoredRound.own !== 3);
  assert.equal((await play(restored,restoredRound,3)).status,409);
  assert.equal((await play(host,departed,4)).status,200);
  assert.equal((await host.state()).round.phase,'closing');
});

test('room management checks the host, preserves participant seats, and frees kicked connections',async()=>{
  const h = harness();
  const host = await h.join('A'), guest = await h.join('B'), observer = await h.join('C');
  await host.send('browse',{choice:'circle-cross'});
  await host.send('choose',{choice:'circle-cross'});
  const setSpectator = (actor,player,spectating)=>actor.send('participation',{player,spectating});
  assert.equal((await setSpectator(guest,guest.name,true)).status,403);
  assert.equal((await host.send('kick',{player:host.name})).status,409);
  assert.equal((await host.send('transfer',{player:host.name})).status,409);
  assert.equal((await setSpectator(host,observer.name,true)).status,200);
  h.advance(15_000);
  await guest.get();
  assert.equal((await host.state()).players.find(p=>p.id===observer.name).online,false);
  assert.equal((await host.send('swapPlayers',{player:host.name,other:observer.name})).status,200);
  assert.deepEqual((await host.state()).players.map(p=>p.id),['C','B','A']);
  assert.equal((await host.send('start')).status,200);
  assert.deepEqual(h.raw().round.ids,['B','A']);
  const entrant = await h.join('D');
  assert.equal((await setSpectator(host,guest.name,true)).status,409);
  assert.equal((await host.send('swapPlayers',{player:entrant.name,other:host.name})).status,409);
  assert.equal((await setSpectator(host,entrant.name,true)).status,200);
  assert.equal((await setSpectator(host,entrant.name,false)).status,200);
  assert.equal((await setSpectator(host,observer.name,false)).status,200);
  assert.equal((await setSpectator(host,observer.name,true)).status,200);
  assert.equal((await host.send('kick',{player:observer.name})).status,200);
  assert.equal((await observer.get()).status,401);
  const returned = await h.join(observer.name);
  assert.equal((await returned.state()).players.find(p=>p.id===observer.name).participation,'entrant');
  assert.equal((await host.send('transfer',{player:entrant.name})).status,200);
  assert.equal((await host.send('lobby')).status,409);
  assert.equal((await entrant.send('kick',{player:guest.name})).status,200);
  assert.equal((await guest.get()).status,401);
  const rejoined = await h.join(guest.name);
  assert.equal((await rejoined.state()).players.find(p=>p.id===guest.name).participation,'player');
  assert.deepEqual(h.raw().round.ids,['B','A']);
  assert.equal((await entrant.send('lobby')).status,200);
  assert.ok((await entrant.state()).players.every(p=>p.participation==='player'));
});

test('legacy room roles recover against the match and expiry runs the same consensus exit rule',async()=>{
  const h = harness();
  const host = await h.join('A'), guest = await h.join('B');
  await host.send('choose',{choice:'tier'});
  await host.send('settings',{settings:{mode:4}});
  await host.send('start');
  const entrant = await h.join('C'), spectator = await h.join('D');
  const legacy = h.raw();
  for (const player of legacy.players) delete player.participation;
  h.sqlite.prepare('UPDATE room SET state = ?').run(JSON.stringify(legacy));
  const state = await host.state();
  assert.deepEqual(state.players.map(p=>p.participation),['player','player','entrant','entrant']);
  await host.send('participation',{player:spectator.name,spectating:true});
  for (let i=0;i<3;i++) {
    h.advance(14_999);
    await Promise.all([host.get(),entrant.get(),spectator.get()]);
  }
  assert.equal((await host.state()).players.find(p=>p.id===guest.name).online,false);
  assert.equal((await host.state()).playing,true);
  h.advance(3);
  const after = await host.state();
  assert.equal(after.round,null);
  assert.deepEqual(after.players.map(p=>[p.id,p.participation]),[['A','player'],['C','player'],['D','spectator']]);
  assert.equal((await guest.get()).status,401);
  assert.deepEqual((await host.history()).record,[]);
});

test('a swap adjusts Tier nominations and a spectator host can start the frozen roster',async()=>{
  const h = harness();
  const host = await h.join('A');
  for (const name of ['B','C','D']) await h.join(name);
  await host.send('choose',{choice:'tier'});
  await host.send('settings',{settings:{mode:3,difficulty:'easy',nominatedSetter:'B',nominatedParent:'C'}});
  assert.equal((await host.send('swapPlayers',{player:'C',other:'D'})).status,200);
  assert.deepEqual((await host.state()).players.map(p=>p.id),['A','B','D','C']);
  assert.equal((await host.state()).settings.nominatedParent,'D');
  assert.equal((await host.send('participation',{player:'D',spectating:true})).status,200);
  assert.equal((await host.send('participation',{player:'A',spectating:true})).status,200);
  assert.equal((await host.state()).settings.nominatedParent,'C');
  const start = await host.send('start');
  assert.equal(start.status,200);
  assert.deepEqual(h.raw().round.ids,['B','C']);
  assert.equal(start.state.host,'A');
  assert.equal((await host.send('end')).status,200);
  assert.deepEqual(watchers(await host.state()),['A','D']);
});

async function selectHints(h,names = ['アキ','ミナ','カイ']) {
  const players = await Promise.all(names.map(name=>h.join(name)));
  const room = await players[0].state();
  const host = players.find(player=>player.name === room.host);
  assert.equal((await host.send('browse',{choice:HINT_GAME})).status,200);
  assert.equal((await host.send('choose',{choice:HINT_GAME})).status,200);
  const order = (await host.state()).players.map(p=>players.find(player=>player.name === p.id));
  return {host,order};
}

test('hint game isolates private fields by authenticated seat and commits exactly one synchronized round',async()=>{
  const h = harness();
  const {host,order:[answerer,setter,writer,watcher]} = await selectHints(h,['アキ','ミナ','カイ','ソラ']);
  assert.deepEqual((await host.state()).hintSettings,{seconds:60,answerSeconds:60,answerer:null,setter:null});
  assert.equal((await host.send('participation',{player:watcher.name,spectating:true})).status,200);
  assert.equal((await host.send('start')).status,200);
  const late = await h.join('ノノ');
  const round = async player=>(await player.state()).round;
  const view = await round(setter);
  const initial = view.candidate;
  assert.ok(initial);
  for (const player of [answerer,writer,watcher,late]) assert.equal(Object.hasOwn(await round(player),'candidate'),false);
  assert.equal((await writer.send('hintReroll')).status,403);
  assert.equal((await h.join(setter.name)).code,'protectedSeat');
  const replacementSession = await h.join(setter.name,'cat',setter.token);
  assert.equal((await setter.get()).status,401);
  assert.equal((await round(replacementSession)).candidate,initial);
  assert.equal((await replacementSession.send('hintReroll')).status,200);
  assert.notEqual((await round(replacementSession)).candidate,initial);
  assert.equal((await replacementSession.send('hintTopic',{source:'custom',text:' \n '})).status,400);
  assert.equal((await replacementSession.send('hintTopic',{source:'custom',text:' 青い惑星 '})).status,200);
  h.advance(TURN_GRACE_DEFAULTS.readyMs);
  const write = await round(writer);
  assert.equal(write.topic,'青い惑星');
  for (const person of [answerer,watcher,late]) assert.equal(Object.hasOwn(await round(person),'topic'),false);
  assert.equal((await writer.send('hintSubmit',{turn:1,text:'  '})).status,400);
  assert.equal((await writer.send('hintSubmit',{turn:1,text:'空白',automatic:true})).status,409);
  assert.equal((await answerer.send('hintSubmit',{turn:1,text:'閲覧'})).status,403);
  assert.equal((await writer.send('hintSubmit',{turn:1,text:'内緒のヒント'})).status,200);
  assert.equal((await writer.send('hintSubmit',{turn:1,text:'上書き'})).status,409);
  assert.equal((await round(writer)).ownHint,'内緒のヒント');
  assert.ok((await round(watcher)).done.includes(writer.name));
  for (const person of [answerer,replacementSession,watcher,late]) {
    assert.ok(!JSON.stringify(await round(person)).includes('内緒のヒント'));
  }
  assert.equal((await replacementSession.send('hintSubmit',{turn:1,text:'地球'})).state.round.phase,'review');
  for (const person of [answerer,watcher,late]) {
    const current = await round(person);
    assert.equal(Object.hasOwn(current,'hints'),false);
    assert.equal(Object.hasOwn(current,'done'),false);
  }
  assert.deepEqual((await round(writer)).hints.map(hint=>hint.id),[setter.name,writer.name]);
  assert.equal((await writer.send('hintToggle',{player:writer.name,enabled:false})).status,403);
  assert.equal((await replacementSession.send('hintToggle',{player:writer.name,enabled:false})).status,200);
  assert.equal((await round(writer)).hints[1].enabled,false);
  assert.equal((await replacementSession.send('hintToggle',{player:setter.name,enabled:false})).state.round.phase,'review');
  assert.equal((await replacementSession.send('hintToggle',{player:setter.name,enabled:true})).status,200);
  assert.equal((await replacementSession.send('hintReview')).state.round.phase,'answer');
  assert.equal((await replacementSession.send('hintToggle',{player:writer.name,enabled:true})).status,403);
  for (const person of [answerer,watcher,late]) {
    const current = await round(person);
    assert.equal(Object.hasOwn(current,'topic'),false);
    assert.deepEqual(current.hints,[{id:setter.name,text:'地球',enabled:true},{id:writer.name,text:'',enabled:false}]);
  }
  const clock = (await round(answerer)).answerClock;
  assert.equal(clock.endsAt-clock.startsAt,60_000);
  assert.equal((await writer.send('hintAnswer',{turn:clock.turn,text:'地球'})).status,403);
  assert.equal((await answerer.send('hintAnswer',{turn:clock.turn,text:'地球'})).status,409);
  h.advance(TURN_GRACE_DEFAULTS.readyMs);
  assert.equal((await answerer.send('hintAnswer',{turn:clock.turn,text:' 地球 '})).status,200);
  assert.equal((await answerer.send('hintAnswer',{text:'上書き'})).status,403);
  assert.equal((await round(watcher)).answer,'地球');
  assert.equal((await writer.send('hintJudge',{correct:true})).status,403);
  const base = await round(replacementSession);
  const judges = await Promise.all([
    replacementSession.send('hintJudge',{correct:true},base),
    replacementSession.send('hintJudge',{correct:true},base),
  ]);
  assert.equal(judges.filter(entry=>entry.status===200).length,1);
  const finished = await watcher.state();
  assert.deepEqual(finished.hintScore,{correct:1,total:1});
  assert.equal(finished.round.hints[1].text,'内緒のヒント');
  assert.equal(finished.round.topic,'青い惑星');
  assert.equal((await watcher.send('start')).status,409);
  const list = (await watcher.history()).record;
  assert.equal(list.length,1);
  const history = (await watcher.history(list[0].id)).record;
  assert.equal(history.originalSetter,setter.name);
  assert.equal(history.answerer,answerer.name);
  assert.equal(history.answer,'地球');
  assert.equal(history.hints[1].text,'内緒のヒント');
  assert.equal(history.roster.length,3);
  assert.equal(Object.hasOwn(history,'hintScore'),false);
  assert.equal(finished.players.find(p=>p.id===late.name).participation,'player');
});

test('hint deadline accepts one automatic packet in grace, preserves duplicates and falls back to blanks',async()=>{
  const h = harness();
  const {host,order:[,setter,writer,sleeper]} = await selectHints(h,['アキ','ミナ','カイ','ソラ']);
  assert.equal((await host.send('settings',{settings:{seconds:1}})).status,200);
  assert.equal((await host.send('start')).status,200);
  assert.equal((await setter.send('hintTopic',{source:'random'})).status,200);
  h.advance(TURN_GRACE_DEFAULTS.readyMs);
  assert.equal((await setter.send('hintSubmit',{turn:1,text:'同じ'})).status,200);
  h.advance(1000);
  assert.equal((await writer.state()).round.phase,'closing');
  assert.equal((await writer.send('hintSubmit',{turn:1,text:'同じ',automatic:true})).status,200);
  assert.equal((await writer.send('hintSubmit',{turn:1,text:'上書き',automatic:true})).status,409);
  h.advance(TURN_GRACE_DEFAULTS.graceMs);
  const review = (await setter.state()).round;
  assert.equal(review.phase,'review');
  assert.deepEqual(review.hints.map(hint=>[hint.text,hint.enabled]),[['同じ',true],['同じ',true],['',false]]);
  assert.equal((await sleeper.send('hintSubmit',{turn:1,text:'遅延',automatic:true})).status,409);
  assert.equal((await setter.send('hintToggle',{player:sleeper.name,enabled:true})).status,400);
  assert.equal((await setter.send('hintToggle',{player:setter.name,enabled:false})).status,200);
  assert.equal((await setter.send('hintToggle',{player:writer.name,enabled:false})).status,200);
  assert.equal((await setter.state()).round.phase,'review');
  const result = await setter.send('hintReview');
  assert.deepEqual(result.state.round.outcome,{correct:false,reason:'noHints'});
  assert.deepEqual(result.state.hintScore,{correct:0,total:1});
});

test('answer acceptance uses a separate clock, resumes after reconnect and records a timeout once',async()=>{
  for (const submit of [true,false]) {
    const h = harness();
    const {host,order:[answerer,setter,writer]} = await selectHints(h);
    assert.equal((await host.send('settings',{settings:{seconds:null,answerSeconds:1}})).status,200);
    assert.equal((await host.send('start')).status,200);
    assert.equal((await setter.send('hintTopic',{source:'random'})).status,200);
    h.advance(TURN_GRACE_DEFAULTS.readyMs);
    for (const player of [setter,writer]) {
      assert.equal((await player.send('hintSubmit',{turn:1,text:'連想'})).status,200);
    }
    const {answerClock} = (await setter.send('hintReview')).state.round;
    assert.equal(answerClock.endsAt-answerClock.startsAt,1000);
    assert.notEqual(answerClock.turn,1);
    const rejoined = await h.join(answerer.name,'cat',answerer.token);
    assert.deepEqual((await rejoined.state()).round.answerClock,answerClock);
    h.advance(TURN_GRACE_DEFAULTS.readyMs);
    assert.equal((await rejoined.send('hintAnswer',{turn:1,text:'古い受付'})).status,409);
    assert.equal((await rejoined.send('hintAnswer',{turn:answerClock.turn,text:'早い',automatic:true})).status,409);
    h.advance(1000);
    assert.equal((await rejoined.state()).round.answerClock.phase,'closing');
    const fields = {turn:answerClock.turn,text:'連想',automatic:true};
    if (submit) {
      assert.equal((await rejoined.send('hintAnswer',fields)).state.round.phase,'judge');
      assert.equal((await setter.send('hintJudge',{correct:true})).status,200);
    } else {
      assert.equal((await rejoined.send('hintAnswer',{...fields,text:'  '})).status,400);
      h.advance(TURN_GRACE_DEFAULTS.graceMs);
      await Promise.all([rejoined.send('hintAnswer',fields),writer.state(),setter.state()]);
      assert.deepEqual((await writer.state()).round.outcome,{correct:false,reason:'answerTimeout'});
    }
    assert.deepEqual((await writer.state()).hintScore,{correct:Number(submit),total:1});
    assert.equal((await writer.history()).record.length,1);
    assert.equal((await writer.state()).round.hints.length,2);
  }
});

test('hint series rotates and consumes role overrides, avoids used topics, and resets on lobby return',async()=>{
  const h = harness();
  const {host,order} = await selectHints(h,['アキ','ミナ','カイ','ソラ']);
  const [first,second,third,fourth] = order;
  assert.equal((await host.send('settings',{settings:{setter:second.name}})).status,400);
  assert.equal((await host.send('settings',{settings:{answerer:third.name,setter:third.name}})).status,400);
  assert.equal((await host.send('settings',{settings:{answerer:third.name,setter:first.name,seconds:null,answerSeconds:null}})).status,200);
  const firstRound = (await host.send('start')).state;
  assert.deepEqual(firstRound.roundPlayers.map(p=>p.id),[third.name,first.name,second.name,fourth.name]);
  assert.deepEqual(firstRound.hintSettings,{seconds:null,answerSeconds:null,answerer:null,setter:null});
  const draw = (await first.state()).round.candidate;
  assert.equal((await first.send('hintTopic',{source:'random'})).status,200);
  h.advance(TURN_GRACE_DEFAULTS.readyMs);
  for (const player of [first,second,fourth]) {
    assert.equal((await player.send('hintSubmit',{turn:1,text:'連想'})).status,200);
  }
  assert.equal((await first.send('hintReview')).status,200);
  const {answerClock} = (await third.state()).round;
  assert.equal(answerClock.endsAt,null);
  h.advance(TURN_GRACE_DEFAULTS.readyMs);
  assert.equal((await third.send('hintPass',{turn:answerClock.turn})).status,200);
  assert.equal((await host.send('backSettings')).status,200);
  assert.equal((await host.state()).hintScore.total,1);
  assert.equal((await host.send('swapPlayers',{player:first.name,other:fourth.name})).status,200);
  const next = (await host.send('start')).state;
  assert.equal(next.round.answerer,fourth.name);
  assert.equal(next.round.topicSetter,second.name);
  assert.notEqual((await second.state()).round.candidate,draw);
  assert.equal((await host.send('lobby')).status,200);
  assert.equal(Object.hasOwn(h.raw(),'hintSession'),false);
  assert.equal((await host.history()).record.length,1);
  assert.equal((await host.send('choose',{choice:HINT_GAME})).status,200);
  assert.deepEqual((await host.state()).hintScore,{correct:0,total:0});
  assert.equal((await host.state()).hintSettings.seconds,null);
  assert.equal((await host.state()).hintSettings.answerSeconds,null);
});

test('hint game delegates judging after a departure, removes departed secrets, and preserves accepted submissions',async()=>{
  const h = harness();
  const {host,order:[answerer,setter,delegate,writer]} = await selectHints(h,['アキ','ミナ','カイ','ソラ']);
  assert.equal((await host.send('settings',{settings:{seconds:null}})).status,200);
  assert.equal((await host.send('start')).status,200);
  assert.equal((await setter.send('hintTopic',{source:'custom',text:'砂浜'})).status,200);
  h.advance(TURN_GRACE_DEFAULTS.readyMs);
  assert.equal((await setter.send('hintSubmit',{turn:1,text:'貝'})).status,200);
  assert.equal((await host.send('kick',{player:setter.name})).status,200);
  const returned = await h.join(setter.name);
  const returnedState = await returned.state();
  assert.ok(returnedState.players.find(p=>p.id===setter.name).spectator);
  assert.equal(returnedState.round.participant,false);
  assert.equal(Object.hasOwn(returnedState.round,'topic'),false);
  assert.equal(returnedState.round.topicSetter,delegate.name);
  assert.equal((await delegate.send('hintSubmit',{turn:1,text:'砂'})).status,200);
  const reconnected = await h.join(delegate.name,'cat',delegate.token);
  assert.equal((await reconnected.state()).round.ownHint,'砂');
  assert.equal((await writer.send('hintSubmit',{turn:1,text:'夏'})).status,200);
  assert.equal((await returned.send('hintReview')).status,403);
  const reveal = await reconnected.send('hintReview');
  assert.equal(reveal.state.round.hints[0].text,'貝');
  h.advance(TURN_GRACE_DEFAULTS.readyMs);
  assert.equal((await answerer.send('hintAnswer',{turn:reveal.state.round.answerClock.turn,text:'海辺'})).status,200);
  assert.equal((await reconnected.send('hintJudge',{correct:true})).status,200);
  const result = await writer.state();
  const history = (await writer.history(result.round.id)).record;
  assert.equal(history.originalSetter,setter.name);
  assert.equal(history.substitute,delegate.name);
  assert.deepEqual(result.hintScore,{correct:1,total:1});
});

test('hint game handles waiting for offline deputies, formal exits, and unfinished matches',async()=>{
  const h = harness();
  const {host,order:[answerer,setter,third,fourth]} = await selectHints(h,['アキ','ミナ','カイ','ソラ']);
  assert.equal((await host.send('settings',{settings:{seconds:null}})).status,200);
  assert.equal((await host.send('start')).status,200);
  h.advance(16_000);
  assert.equal((await setter.send('leave')).status,200);
  assert.equal((await answerer.state()).round.topicSetter,setter.name);
  assert.equal((await fourth.state()).round.topicSetter,fourth.name);
  assert.equal((await fourth.send('hintTopic',{source:'random'})).status,200);
  h.advance(TURN_GRACE_DEFAULTS.readyMs);
  assert.equal((await third.send('leave')).status,200);
  const ended = await fourth.state();
  assert.equal(ended.round,null);
  assert.equal(ended.hintInterrupted,true);
  assert.deepEqual(ended.hintScore,{correct:0,total:0});
  assert.equal((await fourth.history()).record.length,0);
  const thirdAgain = await h.join(third.name);
  assert.equal((await host.send('settings',{settings:{answerer:answerer.name}})).status,200);
  assert.equal((await host.send('start')).status,200);
  assert.equal((await answerer.send('leave')).status,200);
  const failed = await thirdAgain.state();
  assert.deepEqual(failed.round.outcome,{correct:false,reason:'answererLeft'});
  assert.equal(failed.round.topic,null);
  assert.deepEqual(failed.hintScore,{correct:0,total:1});
  assert.equal((await thirdAgain.history()).record.length,1);
});

test('hint game accepts ten players, rejects duplicate role operations, and hides the game for cached clients',async()=>{
  const h = harness();
  const {host,order} = await selectHints(h,Array.from({length:10},(_,i)=>'参加'+(i+1)));
  const [,setter,...others] = order;
  const cached = {'X-App-Version':'10.1.0'};
  const previous = await h.req('state',null,host.token,cached);
  assert.equal(previous.state.game,null);
  assert.equal(previous.version,VERSION);
  assert.equal((await host.send('start')).status,200);
  assert.equal((await setter.send('hintTopic',{source:'random'})).status,200);
  h.advance(TURN_GRACE_DEFAULTS.readyMs);
  const sameView = (await setter.state()).round;
  const results = await Promise.all([setter,...others].map(player=>player.send('hintSubmit',{turn:1,text:'手がかり'},sameView)));
  assert.ok(results.every(result=>result.status===200));
  const compare = (await setter.state()).round;
  assert.equal(compare.phase,'review');
  assert.equal(compare.hints.length,9);
  assert.ok(compare.hints.every(hint=>hint.enabled));
  assert.equal((await setter.send('hintTopic',{source:'random'},sameView)).status,409);
});

test('hint game needs three playing seats and completes unlimited writing after a hint writer formally exits',async()=>{
  const h = harness();
  const {host,order:[answerer,setter,third,fourth]} = await selectHints(h,['アキ','ミナ','カイ','ソラ']);
  for (const player of [third,fourth]) {
    assert.equal((await host.send('participation',{player:player.name,spectating:true})).status,200);
  }
  assert.match((await host.send('start')).error,/3人以上/);
  for (const player of [third,fourth]) {
    assert.equal((await host.send('participation',{player:player.name,spectating:false})).status,200);
  }
  assert.equal((await host.send('settings',{settings:{seconds:null}})).status,200);
  assert.equal((await host.send('start')).status,200);
  assert.equal((await setter.send('hintTopic',{source:'random'})).status,200);
  h.advance(TURN_GRACE_DEFAULTS.readyMs);
  assert.equal((await setter.send('hintSubmit',{turn:1,text:'１'})).status,200);
  assert.equal((await third.send('hintSubmit',{turn:1,text:'２'})).status,200);
  assert.equal((await answerer.state()).round.phase,'select');
  assert.equal((await fourth.send('leave')).status,200);
  const compared = (await setter.state()).round;
  assert.equal(compared.phase,'review');
  assert.deepEqual(compared.hints.at(-1),{id:fourth.name,text:'',enabled:false});
});
