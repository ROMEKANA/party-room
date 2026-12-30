import {test} from 'node:test';
import assert from 'node:assert/strict';
import {displayedPlayers} from '../scripts/test-support/player-display.mjs';
import {harness} from '../scripts/test-support/online.mjs';
import {roundText,UNANIMOUS_GAME} from '../shared/games/unanimous-game/settings.js';
import {TOPICS_BY_MODE} from '../server/games/unanimous-game/topics.js';
import {actionSound,publicSound} from '../web/game-sounds.js';

async function setup(t,n = 2,settings = {},spectator = false) {
  const h = harness();
  t.after(()=>h.sqlite.close());
  const people = [];
  for (let i=0;i<n;i++) people.push(await h.join('P'+i));
  const [host] = people;
  const guest = spectator ? await h.join('見学者') : null;
  if (guest) await ok(host,'participation',{player:guest.name,spectating:true});
  await ok(host,'browse',{choice:UNANIMOUS_GAME});
  await ok(host,'choose',{choice:UNANIMOUS_GAME});
  if (Object.keys(settings).length) await ok(host,'settings',{settings});
  return {h,people,host,guest};
}

async function ok(player,type,fields) {
  const result = await player.send(type,fields);
  assert.equal(result.status,200,result.error ?? type);
  return result.state;
}

function payload(state,type,fields = {}) {
  return {id:crypto.randomUUID(),type,scope:state.scope,game:state.game,
    round:state.round?.id ?? null,version:state.round?.version ?? 0,...fields};
}

async function openAnswers(h,setter,topic) {
  const waiting = await ok(setter,'unanimousTopic',topic === undefined ? {source:'random'} : {source:'custom',text:topic});
  assert.equal(waiting.round.phase,'prepare');
  h.advance(waiting.common.readyMs);
  return setter.state();
}

const answer = (player,state,text,automatic = false)=>ok(player,'unanimousAnswer',{turn:state.round.turn,text,automatic});

async function finish(h,host,players,success) {
  const initial = await ok(host,'start');
  const setter = players.find(p=>p.name === initial.round.topicSetter);
  assert.deepEqual(displayedPlayers(initial).filter(p=>p.roles.includes('お題決定者')).map(p=>p.id),[setter.name]);
  const active = await openAnswers(h,setter);
  await Promise.all(players.map(p=>answer(p,active,'同じ')));
  h.advance(active.common.graceMs);
  await ok(setter,'unanimousReveal',{player:null});
  const result = await ok(setter,'unanimousJudge',{success});
  const entries = displayedPlayers(result);
  assert.deepEqual(entries.filter(p=>p.roles.includes('お題決定者')).map(p=>p.id),[setter.name]);
  assert.ok(entries.every(p=>p.mark === null));
  return {setter,result};
}

test('settings restore, start guards, and valid topics in both modes at 2 and 10 players',async t=>{
  for (const topics of Object.values(TOPICS_BY_MODE)) {
    assert.equal(topics.length,374);
    assert.equal(new Set(topics).size,topics.length);
    assert.ok(topics.every(topic=>roundText(topic) === topic));
  }
  const distinctTopics = new Set(TOPICS_BY_MODE.distinct);
  assert.equal(TOPICS_BY_MODE.match.filter(topic=>distinctTopics.has(topic)).length,321);
  assert.ok(TOPICS_BY_MODE.match.includes('この中で一番早起きなのは？'));
  assert.ok(TOPICS_BY_MODE.distinct.includes('あなたは何番目に早起き？'));
  assert.ok(!TOPICS_BY_MODE.match.includes('あなたは何番目に早起き？'));
  assert.ok(!distinctTopics.has('この中で一番早起きなのは？'));
  const one = await setup(t,1,{},true);
  assert.match((await one.host.send('start')).error,/2人以上/);
  assert.deepEqual((await one.host.state()).unanimousSettings,{mode:'match',setter:null,seconds:60,flipMs:240});
  for (const settings of [{mode:'other'},{seconds:2},{flipMs:0},{flipMs:'240'},{setter:one.guest.name},{arbitrary:true}]) {
    assert.equal((await one.host.send('settings',{settings})).status,400);
  }
  let row = one.h.raw();
  row.unanimousSettings = {mode:'distinct',setter:'gone',seconds:'wrong'};
  one.h.sqlite.prepare('UPDATE room SET state=?').run(JSON.stringify(row));
  assert.deepEqual((await one.host.state()).unanimousSettings,{mode:'distinct',setter:null,seconds:60,flipMs:240});
  for (const count of [2,10]) {
    for (const mode of ['match','distinct']) {
      const {h,host,people} = await setup(t,count,{mode});
      if (count === 10) assert.equal((await h.join('11人目')).code,'full');
      const started = await ok(host,'start');
      const setter = people.find(p=>p.name === started.round.topicSetter);
      assert.ok(setter);
      assert.equal(started.round.mode,mode);
      assert.ok(TOPICS_BY_MODE[mode].includes((await setter.state()).round.candidate));
      assert.equal(h.raw().round.ids.length,count);
    }
  }
  const {h,host,people} = await setup(t);
  h.advance(14000);
  await host.state();
  h.advance(1500);
  assert.match((await host.send('start')).error,/切断中/);
  await people[1].state();
  await ok(host,'start');
});

test('round start and reroll draw mode-specific player topics from the same pool',async t=>{
  t.mock.method(Math,'random',()=>0.999999);
  for (const mode of ['match','distinct']) {
    const {h,host} = await setup(t,2,{mode,setter:'P0'});
    const topics = TOPICS_BY_MODE[mode];
    const started = await ok(host,'start');
    assert.equal(started.round.candidate,topics.at(-1));
    const rerolled = await ok(host,'unanimousReroll');
    assert.equal(rerolled.round.candidate,topics.at(-2));
    const active = await openAnswers(h,host);
    assert.equal(active.round.topic,rerolled.round.candidate);
  }
});

test('answer delivery starts after collection while card reveals and judgment stay synchronized',async t=>{
  const {h,host,people,guest} = await setup(t,2,{setter:'P1',seconds:null},true);
  const [,setter] = people;
  const initial = await ok(host,'start');
  const entrant = await h.join('中途参加');
  const first = await setter.state();
  assert.equal(first.round.topicSetter,setter.name);
  assert.equal(first.unanimousSettings.setter,null);
  for (const viewer of [host,guest,entrant]) {
    assert.equal((await viewer.state()).round.candidate,undefined);
    assert.equal((await viewer.send('unanimousTopic',{source:'custom',text:'隠す'})).status,403);
  }
  const rerolled = await ok(setter,'unanimousReroll');
  assert.notEqual(rerolled.round.candidate,first.round.candidate);
  for (const text of [' ', '長'.repeat(61)]) assert.equal((await setter.send('unanimousTopic',{source:'custom',text})).status,400);
  assert.equal((await setter.send('unanimousTopic',{source:'random'},first.round)).code,'stale');
  const active = await openAnswers(h,setter,'  犬派？ 猫派？  ');
  assert.equal(active.round.topic,'犬派？ 猫派？');
  assert.equal(active.round.endsAt,null);
  assert.equal((await setter.send('unanimousJudge',{success:true})).code,'stale');
  assert.equal((await guest.send('unanimousAnswer',{turn:active.round.turn,text:'参加不可'})).status,403);
  assert.equal((await entrant.send('unanimousAnswer',{turn:active.round.turn,text:'参加不可'})).status,403);
  for (const text of [' ', '長'.repeat(61)]) assert.equal((await host.send('unanimousAnswer',{turn:active.round.turn,text})).status,400);
  const submission = payload(active,'unanimousAnswer',{turn:active.round.turn,text:'  合言葉\n777!?  '});
  const parallel = await Promise.all([h.req('action',submission,host.token),h.req('action',submission,host.token)]);
  for (const item of parallel) {
    assert.equal(item.status,200);
    assert.equal(item.state.round.topic,undefined);
    assert.doesNotMatch(JSON.stringify(item),/合言葉|unanimousRecovery/);
  }
  assert.equal((await host.send('unanimousAnswer',{turn:active.round.turn,text:'変更'})).code,'unanimousClosed');
  assert.equal((await h.join(host.name)).code,'protectedSeat');
  const recovered = await h.join(host.name,'cat',host.token);
  assert.equal((await host.get()).status,401);
  for (const viewer of [recovered,setter,guest,entrant]) {
    const view = await viewer.state();
    assert.deepEqual(view.round.done,[host.name]);
    assert.equal(view.round.answers,undefined);
    assert.doesNotMatch(JSON.stringify(view),/合言葉|unanimousRecovery/);
  }
  assert.equal((await recovered.state()).round.topic,undefined);
  assert.equal((await recovered.history(initial.round.id)).status,404);
  const last = await answer(setter,active,'!');
  assert.equal(last.round.phase,'closing');
  assert.equal(last.round.topic,undefined);
  h.advance(active.common.graceMs);
  const expected = [{id:host.name,text:'合言葉\n777!?'},{id:setter.name,text:'!'}];
  for (const viewer of [recovered,setter,guest,entrant]) {
    const view = await viewer.state();
    assert.equal(view.round.phase,'judge');
    assert.deepEqual(view.round.answers,expected);
    assert.deepEqual(view.round.revealed,[]);
  }
  const closed = await setter.state();
  assert.equal((await setter.send('unanimousJudge',{success:true})).status,409);
  assert.equal((await setter.send('unanimousReveal',{player:'invalid'})).status,400);
  for (const viewer of [recovered,guest,entrant]) {
    assert.equal((await viewer.send('unanimousReveal',{player:null})).status,403);
  }
  const uncover = payload(closed,'unanimousReveal',{player:setter.name});
  const oneCard = await h.req('action',uncover,setter.token);
  assert.deepEqual(oneCard.state.round.revealed,[setter.name]);
  assert.deepEqual((await h.req('action',uncover,setter.token)).state.round.revealed,[setter.name]);
  const repeated = await setter.send('unanimousReveal',{player:setter.name});
  assert.equal(repeated.state.round.version,oneCard.state.round.version);
  for (const viewer of [recovered,guest,entrant]) {
    assert.deepEqual((await viewer.state()).round.revealed,[setter.name]);
  }
  assert.equal((await recovered.send('unanimousJudge',{success:true})).status,403);
  assert.equal((await guest.send('unanimousJudge',{success:true})).status,403);
  const judging = await ok(setter,'unanimousReveal',{player:host.name});
  assert.deepEqual(judging.round.revealed,[host.name,setter.name]);
  const verdict = payload(judging,'unanimousJudge',{success:true});
  const judges = await Promise.all([h.req('action',verdict,setter.token),h.req('action',verdict,setter.token),
    h.req('action',payload(judging,'unanimousJudge',{success:false}),setter.token)]);
  assert.deepEqual(judges.map(x=>x.status).sort(),[200,200,409]);
  assert.deepEqual((await recovered.state()).unanimousScore,{successes:1,total:1,streak:1});
  const history = (await guest.history(initial.round.id)).record;
  assert.deepEqual(history.roster.map(p=>p.id),['P0','P1']);
  assert.deepEqual(history.answers,expected);
  assert.equal(history.gameId,UNANIMOUS_GAME);
  assert.equal(history.originalSetter,'P1');
  assert.equal(history.judge,'P1');
  assert.equal(history.success,true);
  assert.equal(history.settings.seconds,null);
  assert.equal(history.settings.setter,'P1');
  assert.equal(history.mode,'match');
  assert.equal((await recovered.history()).record.length,1);
  const next = await ok(recovered,'start');
  assert.equal(next.round.topicSetter,entrant.name);
  assert.equal(next.round.revealed,undefined);
  for (const type of ['unanimousReveal','unanimousJudge']) {
    assert.equal((await h.req('action',payload(judging,type,{player:null,success:true}),setter.token)).code,'stale');
  }
});

test('a deadline accepts simultaneous valid submissions in grace and shows other seats as unanswered',async t=>{
  const {h,people,host} = await setup(t,5,{mode:'distinct',seconds:1,setter:'P0'});
  await ok(host,'start');
  const prepare = await ok(host,'unanimousTopic',{source:'random'});
  const turn = prepare.round.turn;
  assert.equal((await host.send('unanimousAnswer',{turn,text:'早い'})).code,'unanimousClosed');
  h.advance(prepare.common.readyMs);
  const active = await host.state();
  assert.equal((await host.send('unanimousAnswer',{turn:turn+1,text:'古い受付'})).code,'unanimousClosed');
  assert.equal((await host.send('unanimousAnswer',{turn,text:'早い自動',automatic:true})).code,'unanimousClosed');
  const accepted = await answer(host,active,'１');
  assert.equal(accepted.round.topic,undefined);
  h.advance(1000);
  const timeout = await host.state();
  assert.equal(timeout.round.phase,'closing');
  assert.equal((await people[1].send('unanimousAnswer',{turn,text:'  ',automatic:true})).status,400);
  const submit = (p,text,automatic)=>h.req('action',payload(timeout,'unanimousAnswer',{turn,text,automatic}),p.token);
  const concurrent = await Promise.all([submit(people[1],'2',true),submit(people[1],'変更',false),submit(people[2],'3',false)]);
  assert.deepEqual(concurrent.map(x=>x.status).sort(),[200,200,409]);
  assert.doesNotMatch(JSON.stringify(concurrent),/変更|"answers"/);
  const winningAnswer = concurrent[0].status === 200 ? '2' : '変更';
  h.advance(prepare.common.graceMs);
  assert.equal((await people[3].send('unanimousAnswer',{turn,text:'遅刻',automatic:true})).code,'unanimousClosed');
  const shown = await host.state();
  assert.deepEqual(shown.round.answers.map(x=>x.text),['１',winningAnswer,'3',null,null]);
  assert.equal(shown.round.outcome,undefined);
  const reveal = player=>h.req('action',payload(shown,'unanimousReveal',{player}),host.token);
  const overlapping = await Promise.all([reveal('P4'),reveal('P0'),reveal('P3')]);
  assert.ok(overlapping.every(result=>result.status === 200));
  assert.deepEqual((await people[3].state()).round.revealed,['P0','P3','P4']);
  assert.equal((await host.send('unanimousJudge',{success:false})).status,409);
  const batch = await Promise.all([reveal(null),reveal('P2')]);
  assert.ok(batch.every(result=>result.status === 200));
  assert.deepEqual((await people[2].state()).round.revealed,people.map(p=>p.name));
  assert.equal((await ok(host,'unanimousJudge',{success:false})).round.outcome.success,false);
});

test('settings and modes preserve the session until the lobby and consume every new nomination',async t=>{
  const {h,host,people} = await setup(t,3,{setter:'P2',seconds:null});
  const first = await finish(h,host,people,true);
  assert.equal(first.setter.name,'P2');
  assert.deepEqual(first.result.unanimousScore,{successes:1,total:1,streak:1});
  await ok(host,'backSettings');
  await ok(host,'settings',{settings:{mode:'distinct'}});
  const second = await finish(h,host,people,false);
  assert.equal(second.setter.name,'P0');
  assert.deepEqual(second.result.unanimousScore,{successes:1,total:2,streak:0});
  await ok(host,'backSettings');
  await ok(host,'settings',{settings:{setter:'P2'}});
  const third = await finish(h,host,people,true);
  assert.equal(third.setter.name,'P2');
  assert.deepEqual(third.result.unanimousScore,{successes:2,total:3,streak:1});
  assert.deepEqual((await host.history()).record.map(r=>r.mode),['distinct','distinct','match']);
  await ok(host,'lobby');
  await ok(host,'browse',{choice:UNANIMOUS_GAME});
  const setupAgain = await ok(host,'choose',{choice:UNANIMOUS_GAME});
  assert.deepEqual(setupAgain.unanimousScore,{successes:0,total:0,streak:0});
  assert.deepEqual(setupAgain.unanimousSettings,{mode:'distinct',setter:null,seconds:null,flipMs:240});
  assert.equal((await host.history()).record.length,3);
  await ok(host,'resetHistory');
  assert.deepEqual((await host.history()).record,[]);
});

test('temporary disconnection can recover; formal exit transfers authority and keeps the initial card order',async t=>{
  const {h,host,people} = await setup(t,4,{seconds:null,setter:'P1'});
  const [,setter,other,remaining] = people;
  await ok(host,'start');
  h.advance(16000);
  await Promise.all([host.state(),other.state(),remaining.state()]);
  assert.equal((await host.state()).round.topicSetter,setter.name);
  const resumed = await h.join(setter.name,'cat',setter.token);
  assert.ok((await resumed.state()).round.candidate);
  const active = await openAnswers(h,resumed);
  await answer(resumed,active,'最初の出題者');
  await ok(resumed,'leave');
  assert.equal((await other.state()).round.topicSetter,other.name);
  const sameNameEntrant = await h.join(setter.name);
  assert.equal((await sameNameEntrant.state()).round.participant,false);
  assert.equal((await sameNameEntrant.send('unanimousAnswer',{turn:active.round.turn,text:'再参加'})).status,403);
  await ok(remaining,'leave');
  await answer(host,active,'回答1');
  await answer(other,active,'回答2');
  h.advance(active.common.graceMs);
  const shown = await other.state();
  assert.deepEqual(shown.round.answers.map(x=>x.text),['回答1','最初の出題者','回答2',null]);
  assert.equal(shown.round.judge,host.name);
  assert.equal((await other.send('unanimousReveal',{player:null})).status,403);
  await ok(host,'unanimousReveal',{player:setter.name});
  await ok(host,'transfer',{player:other.name});
  assert.equal((await host.send('unanimousReveal',{player:null})).status,403);
  const restored = await h.join(other.name,'cat',other.token);
  assert.deepEqual((await restored.state()).round.revealed,[setter.name]);
  await ok(restored,'unanimousReveal',{player:null});
  await ok(restored,'unanimousJudge',{success:true});
  const detail = (await restored.history(shown.round.id)).record;
  assert.equal(detail.originalSetter,setter.name);
  assert.equal(detail.judge,other.name);
  const next = await ok(restored,'start');
  assert.equal(next.round.topicSetter,other.name);
});

test('loss of the setter waits for recovery grace, transfers when someone eligible reconnects, and can interrupt',async t=>{
  const {h,host,people} = await setup(t,3,{seconds:null,setter:'P0'});
  const [,next,last] = people;
  await ok(host,'start');
  h.advance(31000);
  await Promise.all([next.state(),last.state()]);
  h.advance(14500);
  const probe = await h.join('観戦者');
  assert.equal((await probe.state()).round.topicSetter,next.name);
  await ok(next,'leave');
  const stopped = await last.state();
  assert.equal(stopped.round,null);
  assert.equal(stopped.unanimousInterrupted,true);
  assert.deepEqual(stopped.unanimousScore,{successes:0,total:0,streak:0});
  assert.equal((await probe.history()).record.length,0);
});

test('public audio derives from public phases and accepted operations',()=>{
  const state = (round,playing = true)=>({game:UNANIMOUS_GAME,me:'A',playing,round:{id:'test',topicSetter:'A',...round}});
  const topic = state({phase:'topic'});
  const hidden = state({phase:'select',done:[]});
  const published = state({phase:'judge',done:['A','B'],revealed:[]});
  assert.equal(publicSound(topic),undefined);
  assert.equal(publicSound(topic,topic),undefined);
  assert.equal(publicSound(hidden,topic),'ready');
  assert.equal(publicSound(state({phase:'select',done:['A']}),hidden),undefined);
  assert.equal(publicSound(state({phase:'select',done:['B']}),hidden),'place');
  assert.equal(publicSound(state({phase:'select',done:['B','C']}),hidden),undefined);
  const one = state({phase:'judge',revealed:['B']});
  const both = state({phase:'judge',revealed:['A','B']});
  assert.equal(publicSound(published,hidden),undefined);
  assert.equal(publicSound(one,published),'reveal');
  assert.equal(publicSound(one,hidden),'reveal');
  assert.equal(publicSound(both,published),'reveal');
  assert.equal(publicSound(both,one),'reveal');
  assert.equal(publicSound(one),undefined);
  assert.equal(publicSound(one,one),undefined);
  assert.equal(publicSound(both,both),undefined);
  assert.equal(publicSound(state({phase:'result',outcome:{success:true}},false),published),'finish');
  assert.equal(publicSound(state({phase:'result',outcome:{success:false}},false),published),'miss');
  assert.equal(actionSound(UNANIMOUS_GAME,'unanimousReroll'),'select');
  assert.equal(actionSound(UNANIMOUS_GAME,'unanimousAnswer'),'confirm');
});

test('result roles follow original room seats through disconnect, rejoin, rotation and formal exit',async t=>{
  const {h,host,people,guest} = await setup(t,3,{setter:'P1',seconds:null},true);
  const [,setter,nextHost] = people;
  const {result} = await finish(h,host,people,true);
  const rolesOf = (state,id)=>displayedPlayers(state).find(p=>p.id === id)?.roles;
  const topicRole = 'お題決定者';

  h.advance(16_000);
  const offline = await guest.state();
  assert.deepEqual(rolesOf(offline,setter.name),['切断中',topicRole]);
  const recovered = await h.join(setter.name);
  assert.deepEqual(rolesOf(await recovered.state(),setter.name),[topicRole]);
  assert.equal((await setter.get()).status,401);

  await nextHost.state();
  await ok(host,'transfer',{player:nextHost.name});
  await ok(nextHost,'swapPlayers',{player:setter.name,other:nextHost.name});
  await ok(nextHost,'settings',{settings:{setter:nextHost.name}});
  assert.deepEqual(rolesOf(await guest.state(),setter.name),[topicRole]);
  await ok(nextHost,'participation',{player:setter.name,spectating:true});
  assert.deepEqual(rolesOf(await guest.state(),setter.name),['観戦者']);
  await ok(nextHost,'participation',{player:setter.name,spectating:false});
  assert.deepEqual(rolesOf(await guest.state(),setter.name),[topicRole]);

  const newcomer = await h.join('New');
  assert.deepEqual(rolesOf(await newcomer.state(),newcomer.name),[]);
  await ok(recovered,'leave');
  assert.equal(rolesOf(await guest.state(),setter.name),undefined);
  const namesake = await h.join(setter.name);
  const after = await namesake.state();
  assert.deepEqual(rolesOf(after,setter.name),[]);
  assert.equal(after.round.topicSetter,setter.name);
  assert.deepEqual(after.roundPlayers.map(p=>p.id),result.roundPlayers.map(p=>p.id));
  assert.equal((await namesake.history(result.round.id)).status,200);
  assert.equal((await namesake.send('start')).status,409);

  const next = await ok(nextHost,'start');
  assert.notEqual(next.round.id,result.round.id);
  assert.deepEqual(rolesOf(next,nextHost.name),['ホスト',topicRole]);
  assert.deepEqual(rolesOf(next,setter.name),[]);
  const lobby = await ok(nextHost,'lobby');
  assert.ok(displayedPlayers(lobby).every(p=>!p.roles.includes(topicRole)));
});

test('older in-progress rounds gain result roles and older completed rounds handle missing seat data',async t=>{
  const {h,host,people} = await setup(t,2,{setter:'P0'});
  const initial = await ok(host,'start');
  const omitSeatData = ()=>{
    const state = h.raw();
    delete state.round.resultSeatReplacements;
    h.sqlite.prepare('UPDATE room SET state=?, revision=revision+1').run(JSON.stringify(state));
  };
  omitSeatData();
  const active = await openAnswers(h,host);
  assert.equal(active.round.id,initial.round.id);
  await Promise.all(people.map(p=>answer(p,active,'同じ')));
  h.advance(active.common.graceMs);
  await ok(host,'unanimousReveal',{player:null});
  const result = await ok(host,'unanimousJudge',{success:true});
  assert.deepEqual(displayedPlayers(result)[0].roles,['ホスト','お題決定者']);
  omitSeatData();
  const legacy = await host.state();
  assert.equal(legacy.round.id,result.round.id);
  assert.deepEqual(displayedPlayers(legacy)[0].roles,['ホスト']);
  assert.equal((await host.history(initial.round.id)).status,200);
});
