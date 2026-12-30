import test from 'node:test';
import assert from 'node:assert/strict';
import {displayedPlayers} from '../scripts/test-support/player-display.mjs';
import {VERSION} from '../web/version.js';
import {ADVANCED_MEMORY_BATTLE,BLACK_WHITE_WAR,HINT_GAME,MEMORY_BATTLE,WEREWOLF} from '../web/games.js';
import {TURN_GRACE_DEFAULTS} from '../shared/core/time-settings.js';
import {harness,seats,watchers} from '../scripts/test-support/online.mjs';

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
  assert.ok(displayedPlayers(finished[0].state).every(p=>p.mark === null &&
    p.score === undefined && !p.roles.includes('死亡')));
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
  const entries = displayedPlayers(finished);
  assert.deepEqual(entries.filter(p=>p.roles.includes('回答者')).map(p=>p.id),[answerer.name]);
  assert.deepEqual(entries.filter(p=>p.roles.includes('お題決定者')).map(p=>p.id),[setter.name]);
  assert.ok(entries.every(p=>p.mark === null));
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
  assert.deepEqual(displayedPlayers(next).filter(p=>p.roles.includes('回答者')).map(p=>p.id),[fourth.name]);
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
  assert.deepEqual(displayedPlayers(result).filter(p=>p.roles.includes('お題決定者')).map(p=>p.id),[delegate.name]);
  assert.equal(result.players.find(p=>p.id === setter.name).resultParticipant,undefined);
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
