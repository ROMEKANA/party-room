import test from 'node:test';
import assert from 'node:assert/strict';
import {displayedPlayers} from '../scripts/test-support/player-display.mjs';
import {harness} from '../scripts/test-support/online.mjs';
import {GAME_IDS} from '../web/games.js';
import {ANSWER_LIMIT,PERSONAL_QUIZ,TOPIC_LIMIT,quizText} from '../shared/games/personal-quiz/settings.js';
import {TOPICS} from '../server/games/personal-quiz/topics.js';

const names = ['A','B','C','D','E','F','G','H','I','J'];
const defaults = {nominatedParent:null,nominatedSetter:null,seconds:60,setterAnswers:true};

async function ok(player,type,fields) {
  const response = await player.send(type,fields);
  assert.equal(response.status,200,response.error ?? type);
  return response.state;
}
const settings = (player,values)=>ok(player,'settings',{settings:values});
const selectGame = async host=>{
  await ok(host,'browse',{choice:PERSONAL_QUIZ});
  return ok(host,'choose',{choice:PERSONAL_QUIZ});
};
const payload = (state,type,fields = {})=>({id:crypto.randomUUID(),type,game:state.game,scope:state.scope,
  round:state.round?.id ?? null,version:state.round?.version ?? 0,hostEpoch:state.hostEpoch,...fields});

async function setup(t,count,observer = false) {
  const h = harness();
  t.after(()=>h.sqlite.close());
  const players = {};
  for (const name of names.slice(0,count)) players[name] = await h.join(name);
  const host = players.A;
  const watcher = observer ? await h.join('観戦者') : null;
  if (watcher) await ok(host,'participation',{player:watcher.name,spectating:true});
  await selectGame(host);
  return {h,players,host,watcher};
}

async function openAnswers(h,setter,topic) {
  const state = await ok(setter,'quizTopic',topic ? {source:'custom',text:topic} : {source:'random'});
  assert.equal(state.round.phase,'prepare');
  h.advance(state.common.readyMs);
  return setter.state();
}

async function submit(player,state,text,automatic = false) {
  return ok(player,'quizAnswer',{turn:state.round.turn,text,automatic});
}

async function finishRound(h,host,players) {
  const state = await ok(host,'start');
  const {parent,setter} = state.round;
  const active = await openAnswers(h,players[setter]);
  for (const person of Object.values(players)) {
    if ((await person.state()).round.respondent) await submit(person,active,'同じ');
  }
  h.advance(state.common.graceMs);
  const judge = players[parent];
  const visible = (await judge.state()).round;
  assert.equal(visible.phase,'judge');
  for (const {id} of visible.answers) if (id !== parent) await ok(judge,'quizVerdict',{player:id,correct:true});
  return ok(judge,'quizFinish');
}

test('100 valid topics, latest catalogue position, 3–10 player limits and start guards',async t=>{
  assert.equal(TOPICS.length,100);
  assert.equal(new Set(TOPICS).size,100);
  assert.ok(TOPICS.every(topic=>quizText(topic,TOPIC_LIMIT) === topic));
  assert.equal(GAME_IDS.at(-1),PERSONAL_QUIZ);
  const below = await setup(t,2,true);
  assert.deepEqual((await below.host.state()).quizSettings,defaults);
  assert.match((await below.host.send('start')).error,/3人以上/);
  for (const count of [3,5,10]) {
    const {h,host,players,watcher} = await setup(t,count,count < 10);
    const result = await finishRound(h,host,players);
    assert.equal(result.round.answers.length,count);
    assert.notEqual(result.round.parent,result.round.setter);
    assert.equal(Object.keys(result.quizScores).length,count-1);
    if (watcher) assert.deepEqual((await watcher.state()).round.answers,result.round.answers);
    else assert.equal((await h.join('追加')).code,'full');
  }
  const {h,host,players} = await setup(t,3);
  h.advance(15_001);
  assert.match((await host.send('start')).error,/切断中/);
  await players.B.state();
  await players.C.state();
  await ok(host,'start');
});

test('conditional nominations are consumed once and rearrange only the game rotation',async t=>{
  const {h,players,host} = await setup(t,5);
  for (const options of [{nominatedSetter:'E'},{nominatedParent:'unknown'},{nominatedParent:'A',nominatedSetter:'E'}]) {
    assert.equal((await host.send('settings',{settings:options})).status,400);
  }
  await settings(host,{nominatedParent:'A'});
  assert.equal((await host.send('settings',{settings:{nominatedSetter:'A'}})).status,400);
  await settings(host,{nominatedSetter:'E'});
  assert.equal((await settings(host,{nominatedParent:'B'})).quizSettings.nominatedSetter,null);
  await settings(host,{nominatedSetter:'E'});
  assert.equal((await settings(host,{nominatedParent:null})).quizSettings.nominatedSetter,null);
  await settings(host,{nominatedParent:'B',seconds:null});
  await settings(host,{nominatedSetter:'E'});
  for (const [index,[parent,setter]] of [['B','E'],['E','C'],['C','D'],['D','A'],['A','B'],['B','E']].entries()) {
    const result = await finishRound(h,host,players);
    assert.equal(result.round.number,index+1);
    assert.deepEqual([result.round.parent,result.round.setter],[parent,setter]);
    const entries = displayedPlayers(result);
    assert.deepEqual(entries.filter(p=>p.roles.includes('親')).map(p=>p.id),[parent]);
    assert.deepEqual(entries.filter(p=>p.roles.includes('お題決定者')).map(p=>p.id),[setter]);
    assert.ok(entries.every(p=>p.mark === null && p.score === (result.quizScores[p.id] ?? 0)+'点'));
    assert.deepEqual(result.players.map(p=>p.id),names.slice(0,5));
    assert.deepEqual(result.roundPlayers.map(p=>p.id),['A','B','E','C','D']);
    assert.deepEqual(result.quizSettings,{...defaults,seconds:null});
  }
  const before = await ok(host,'backSettings');
  assert.ok(displayedPlayers(before).every(p=>p.roles.every(role=>role === 'ホスト') &&
    p.score === (before.quizScores[p.id] ?? 0)+'点'));
  const reset = await h.req('action',payload(before,'resetGameSettings'),host.token);
  assert.equal(reset.status,200);
  assert.deepEqual(reset.state.quizScores,before.quizScores);
  assert.deepEqual(reset.state.quizSettings,defaults);
  await settings(host,{nominatedParent:'D'});
  await settings(host,{nominatedSetter:'A'});
  const wrap = await finishRound(h,host,players);
  assert.deepEqual(wrap.roundPlayers.map(p=>p.id),['A','B','E','C','D']);
  assert.equal(wrap.round.number,7);
  assert.deepEqual(wrap.quizNext,{parent:'A',setter:'B'});
});

test('topic permissions, spectator and entrant isolation, and ordered private submissions',async t=>{
  const {h,host,players,watcher} = await setup(t,3,true);
  await settings(host,{nominatedParent:'A',seconds:null,setterAnswers:false});
  const initial = await ok(host,'start');
  const setter = players.B;
  const newcomer = await h.join('中途参加');
  const original = await setter.state();
  assert.ok(TOPICS.includes(original.round.candidate));
  for (const person of [host,players.C,watcher,newcomer]) {
    assert.equal((await person.state()).round.candidate,undefined);
    assert.equal((await person.send('quizReroll')).status,403);
  }
  assert.notEqual((await ok(setter,'quizReroll')).round.candidate,original.round.candidate);
  assert.equal((await setter.send('quizTopic',{source:'random'},original.round)).code,'stale');
  for (const text of ['','  ','あ\nい','あ\tい','🥝'.repeat(61)]) {
    assert.equal((await setter.send('quizTopic',{source:'custom',text})).status,400);
  }
  const active = await openAnswers(h,setter,' '+ '問'.repeat(60)+' ');
  assert.equal(active.round.topic,'問'.repeat(60));
  assert.equal(active.round.endsAt,null);
  assert.equal(active.round.total,2);
  assert.equal(active.round.respondent,false);
  const text = '🥝'.repeat(20);
  for (const person of [setter,watcher,newcomer]) {
    assert.equal((await person.send('quizAnswer',{turn:active.round.turn,text})).status,403);
  }
  for (const invalid of ['　','\u200b','🥝'.repeat(21),'改\n行']) {
    assert.equal((await host.send('quizAnswer',{turn:active.round.turn,text:invalid})).status,400);
  }
  const move = payload(active,'quizAnswer',{turn:active.round.turn,text:' '+text+' '});
  assert.deepEqual((await Promise.all(Array.from({length:2},()=>h.req('action',move,host.token)))).map(r=>r.status),[200,200]);
  for (const person of [host,setter,players.C,watcher,newcomer]) {
    const view = await person.state();
    assert.deepEqual(view.round.done,['A']);
    assert.equal(view.round.answers,undefined);
    assert.doesNotMatch(JSON.stringify(view),/🥝|quizRecovery/);
    assert.equal(view.round.topic,active.round.topic);
  }
  assert.equal((await host.send('quizAnswer',{turn:active.round.turn,text:'上書き'})).code,'quizClosed');
  assert.equal((await players.C.send('quizAnswer',{turn:active.round.turn-1,text})).code,'quizClosed');
  await submit(players.C,active,text);
  h.advance(active.common.graceMs);
  const reveal = await watcher.state();
  assert.deepEqual(reveal.round.answers,[{id:'A',text},{id:'C',text}]);
  assert.equal(reveal.round.phase,'judge');
  assert.equal((await watcher.history(initial.round.id)).status,404);
  assert.equal((await host.send('quizFinish')).status,409);
  assert.equal((await host.send('quizVerdict',{player:'A',correct:true})).status,400);
  assert.equal((await setter.send('quizVerdict',{player:'C',correct:true})).status,403);
  assert.equal((await watcher.send('quizFinish')).status,403);
  await ok(host,'quizVerdict',{player:'C',correct:false});
  assert.deepEqual((await watcher.state()).round.answers,reveal.round.answers);
  const saved = await ok(host,'quizVerdict',{player:'C',correct:true});
  assert.deepEqual(saved.quizScores,{});
  assert.equal((await h.join(host.name)).code,'protectedSeat');
  const recovered = await h.join(host.name,'cat',host.token);
  assert.equal((await host.get()).status,401);
  assert.equal((await recovered.state()).round.answers[1].correct,true);
  const verify = payload(saved,'quizFinish');
  const parallel = await Promise.all([h.req('action',verify,recovered.token),h.req('action',verify,recovered.token),
    h.req('action',payload(saved,'quizFinish'),recovered.token)]);
  assert.deepEqual(parallel.map(r=>r.status).sort(),[200,200,409]);
  assert.deepEqual((await recovered.state()).quizScores,{C:1});
  const list = (await watcher.history()).record;
  assert.equal(list.length,1);
  assert.equal(list[0].correct,1);
  const record = (await watcher.history(initial.round.id)).record;
  assert.deepEqual(record.roster.map(p=>[p.id,p.role,p.respondent]),[['A','parent',true],['B','setter',false],['C',null,true]]);
  assert.deepEqual(record.answers,[{id:'A',text,points:0},{id:'C',text,correct:true,points:1}]);
  assert.equal(record.quizScores,undefined);
  assert.equal((await newcomer.state()).players.find(p=>p.id === newcomer.name).participation,'player');
});

test('deadline accepts a single forced value during grace and retains every blank card',async t=>{
  const {h,host,players,watcher} = await setup(t,3,true);
  await settings(host,{nominatedParent:'A',seconds:1});
  const first = await ok(host,'start');
  const active = await openAnswers(h,players.B);
  const {turn} = active.round;
  assert.equal((await players.B.send('quizAnswer',{turn,text:'早すぎる',automatic:true})).code,'quizClosed');
  await submit(players.B,active,'先に提出');
  h.advance(1000);
  assert.equal((await players.C.send('quizAnswer',{turn,text:'手動は締切済み'})).code,'quizClosed');
  assert.equal((await players.B.send('quizAnswer',{turn,text:'上書き',automatic:true})).code,'quizClosed');
  h.advance(active.common.graceMs-1);
  await submit(players.C,active,'時間切れの入力',true);
  h.advance(1);
  assert.equal((await host.send('quizAnswer',{turn,text:'猶予終了',automatic:true})).code,'quizClosed');
  assert.deepEqual((await watcher.state()).round.answers,[
    {id:'A',text:''},{id:'B',text:'先に提出'},{id:'C',text:'時間切れの入力'},
  ]);
  for (const player of ['B','C']) await ok(host,'quizVerdict',{player,correct:false});
  await ok(host,'quizFinish');
  assert.equal((await watcher.history(first.round.id)).record.answers[0].text,'');
  const second = await ok(host,'start');
  const next = await openAnswers(h,players.C);
  h.advance(1000+next.common.graceMs);
  assert.deepEqual((await watcher.state()).round.answers,[{id:'A',text:''},{id:'B',text:''},{id:'C',text:''}]);
  assert.equal((await players.B.send('quizFinish')).status,409);
  for (const player of ['A','C']) await ok(players.B,'quizVerdict',{player,correct:player === 'A'});
  const result = await ok(players.B,'quizFinish');
  assert.deepEqual(result.quizScores,{A:1});
  assert.equal((await watcher.history(second.round.id)).record.correct,1);
});

test('exit, host handoff, anchor fallback and session boundary preserve the intended records',async t=>{
  const {h,host,players,watcher} = await setup(t,5,true);
  await settings(host,{nominatedParent:'B',seconds:null});
  await settings(host,{nominatedSetter:'E'});
  const {round} = await ok(host,'start');
  await ok(players.E,'leave');
  assert.equal((await host.state()).round.topicOperator,'A');
  await ok(host,'transfer',{player:'C'});
  assert.equal((await players.C.state()).round.topicOperator,'C');
  const active = await openAnswers(h,players.C);
  await submit(players.B,active,'提出済みの親');
  await ok(players.B,'leave');
  await submit(host,active,'予想1');
  await submit(players.C,active,'予想2');
  await ok(players.D,'leave');
  const newcomer = await h.join('F');
  const returned = await h.join('B');
  assert.equal((await returned.state()).round.respondent,false);
  h.advance(active.common.graceMs);
  const judge = await players.C.state();
  assert.equal(judge.round.judgeId,'C');
  assert.deepEqual(judge.round.answers,[
    {id:'A',text:'予想1'},{id:'B',text:'提出済みの親'},{id:'E',text:''},{id:'C',text:'予想2'},{id:'D',text:''},
  ]);
  assert.equal((await host.send('quizFinish')).status,403);
  await ok(players.C,'quizVerdict',{player:'A',correct:true});
  await ok(players.C,'transfer',{player:'A'});
  assert.equal((await host.state()).round.answers[0].correct,true);
  assert.equal((await players.C.state()).round.answers[0].correct,undefined);
  for (const player of ['E','C','D']) await ok(host,'quizVerdict',{player,correct:true});
  const result = await ok(host,'quizFinish');
  assert.deepEqual(result.quizScores,{A:1,C:1});
  assert.deepEqual(result.quizNext,{parent:'C',setter:'F'});
  assert.equal((await watcher.history(round.id)).record.correct,4);
  await ok(host,'backSettings');
  await settings(host,{nominatedParent:'F'});
  await settings(host,{nominatedSetter:'A'});
  await ok(newcomer,'leave');
  const afterExit = await host.state();
  assert.deepEqual(afterExit.quizSettings,{...defaults,seconds:null});
  assert.deepEqual(afterExit.quizScores,{A:1,C:1});
  await ok(host,'lobby');
  await selectGame(host);
  assert.deepEqual((await host.state()).quizScores,{});
  assert.equal((await watcher.history()).record.length,1);
  const nextRound = await ok(host,'start');
  assert.equal(nextRound.round.number,1);
  for (const p of [host,returned,players.C,watcher]) await ok(p,'leave');
  assert.equal(h.raw().quizSession,undefined);
  assert.equal(h.raw().quizSettings.seconds,null);
});

test('a round remains playable with two present players after departure',async t=>{
  const {h,host,players} = await setup(t,3);
  await settings(host,{nominatedParent:'A',seconds:null});
  await ok(host,'start');
  const active = await openAnswers(h,players.B);
  await ok(players.C,'leave');
  await submit(host,active,'親');
  await submit(players.B,active,'予想');
  h.advance(active.common.graceMs);
  assert.equal((await host.state()).round.phase,'judge');
  await ok(host,'quizVerdict',{player:'C',correct:false});
  await ok(host,'quizVerdict',{player:'B',correct:true});
  const result = await ok(host,'quizFinish');
  assert.match(result.startProblem,/3人以上/);
  assert.match((await host.send('start')).error,/3人以上/);
});
