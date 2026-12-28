import test from 'node:test';
import assert from 'node:assert/strict';
import {actWerewolf,advanceWerewolf,applyWolfPoints,startWerewolf,werewolfView,wolfSettings,wolfStartProblem,wolfWinner} from '../server/games/werewolf/werewolf.js';
import {WOLF_ROLES} from '../shared/games/werewolf/werewolf-rules.js';

const grace = {readyMs:500,graceMs:400};
const start = (roles,patch = {})=>{
  const ids = roles.map((_,index)=>String.fromCharCode(65+index));
  const settings = {...wolfSettings(),firstAttack:true,firstExecution:true,nightSeconds:5,
    discussionSeconds:null,voteSeconds:5,resultSeconds:3,...patch,
    roles:Object.fromEntries(roles.filter(role=>role!=='citizen').map(role=>[role,roles.filter(other=>other===role).length]))};
  return startWerewolf(ids,settings,0,grace,()=>roles);
};
const action = (r,id,type,fields = {},now = r.clock.startsAt,host = false)=>
  actWerewolf(r,id,{type,round:r.id,phase:r.phase,turn:r.clock.turn,...fields},now,host);
const openAt = (r,time = r.clock.startsAt,departed = [])=>advanceWerewolf(r,time,new Set(departed),()=>0);
function night(r,id,target) {
  action(r,id,'wolfReveal');
  action(r,id,'wolfNightAction',{target});
  action(r,id,'wolfDone');
}
function closeNight(r) {
  openAt(r);
  openAt(r,r.clock.closesAt ?? r.clock.endsAt+grace.graceMs);
}
function discussion(r) {
  action(r,'A','wolfDiscussion',{operation:'end'},r.clock.startsAt,true);
}
function closeVote(r) {
  openAt(r,r.clock.endsAt+grace.graceMs);
}

test('all 14 roles deal with independent team, apparent role and inspection attributes',()=>{
  assert.equal(Object.keys(WOLF_ROLES).length,14);
  assert.deepEqual(Object.keys(WOLF_ROLES).filter(key=>WOLF_ROLES[key].wolf),['wolf']);
  assert.deepEqual(Object.keys(WOLF_ROLES).filter(key=>WOLF_ROLES[key].black),['wolf','fakeWolf']);
  assert.deepEqual(Object.keys(WOLF_ROLES).filter(key=>WOLF_ROLES[key].team==='wolf'),['wolf','madman','betrayer']);
  for (const role of Object.keys(WOLF_ROLES)) {
    const r = start([role,'wolf','citizen','citizen']);
    action(r,'A','wolfReveal');
    assert.equal(werewolfView(r,'A').apparent,WOLF_ROLES[role].apparent ?? role);
    openAt(r);
    assert.equal(werewolfView(r,'A').intent.kind,WOLF_ROLES[role].action ?? 'suspect');
  }
  assert.match(wolfStartProblem(wolfSettings(),3),/4〜10/);
  assert.equal(wolfStartProblem(wolfSettings({roles:{wolf:2}}),4),'');
  assert.match(wolfStartProblem(wolfSettings({roles:{wolf:3}}),4),/半数/);
  assert.match(wolfStartProblem(wolfSettings({roles:{wolf:2,seer:3}}),4),/超え/);
  assert.match(wolfStartProblem(wolfSettings({roles:{wolf:0}}),4),/1人以上/);
});

test('night order preserves special escape death, guard, direct immunity and collateral death',()=>{
  const assignments = ['wolf','fugitive','fugitive','worker','knight','fakeWolf','streamer','city','city']
    .map(role=>role==='city'?'citizen':role);
  const turns = [
    {targets:['C','A','D','C','C','H','A','A','A'],dead:['B']},
    {targets:['C','A','D','C','H','H','A','A','A'],dead:['B','D']},
    {targets:['H','A','H','H','C','H','A','A','A'],dead:['B']},
    {targets:['H','A','H','H','C','D','A','A','A'],dead:['B','C','D','H']},
  ];
  for (const {targets,dead} of turns) {
    const r = start(assignments);
    openAt(r);
    r.ids.forEach((id,index)=>night(r,id,targets[index]));
    closeNight(r);
    assert.deepEqual(r.dead,dead);
    assert.ok(r.publicNight.includes('動画がアップされました'));
    assert.equal(werewolfView(r,'観戦者').logs.some(l=>l.private),false);
  }
  const r = start(['wolf','fugitive','citizen','citizen'],{firstAttack:false});
  openAt(r);
  r.ids.forEach((id,index)=>night(r,id,index===0?'B':'A'));
  closeNight(r);
  assert.deepEqual(r.dead,[]);
});

test('first-night white selects per-role candidates and handles a missing white candidate',()=>{
  const genuine = start(['seer','wolf','fakeWolf','citizen'],{firstWhite:true,firstAttack:false});
  openAt(genuine);
  action(genuine,'A','wolfReveal');
  assert.equal(werewolfView(genuine,'A').intent.randomWhite,true);
  action(genuine,'A','wolfNightAction');
  assert.match(werewolfView(genuine,'A').action.text,/Dさんは人狼ではありません/);
  assert.throws(()=>action(genuine,'A','wolfNightAction'),/すでに/);
  assert.equal(werewolfView(genuine,'B').logs.some(l=>l.private),false);
  const empty = start(['seer','wolf','fakeWolf','fakeWolf'],{firstWhite:true});
  openAt(empty);
  action(empty,'A','wolfReveal');
  action(empty,'A','wolfNightAction');
  assert.equal(werewolfView(empty,'A').action.text,'有効な対象がいませんでした');

  const falseSeer = start(['falseSeer','wolf','fakeWolf','fakeWolf'],{firstWhite:true});
  openAt(falseSeer);
  action(falseSeer,'A','wolfReveal');
  action(falseSeer,'A','wolfNightAction');
  assert.match(werewolfView(falseSeer,'A').action.text,/人狼ではありません/);
  const disabled = start(['seer','wolf','citizen','citizen'],{firstWhite:true,firstDivine:false});
  action(disabled,'A','wolfReveal');
  assert.equal(werewolfView(disabled,'A').intent.kind,'suspect');
});

test('night ties choose a real wolf target and fake attacks do not participate',()=>{
  const r = start(['wolf','wolf','falseWolf','falseWolf','citizen','citizen','citizen','citizen']);
  openAt(r);
  const targets = ['E','F','G','G','A','A','A','A'];
  r.ids.forEach((id,index)=>night(r,id,targets[index]));
  openAt(r);
  advanceWerewolf(r,r.clock.closesAt,new Set(),()=>0.75);
  assert.deepEqual(r.dead,['F']);
});

test('vote ties show results before a full-roster revote, then honor skip or random execution',()=>{
  for (const skipTie of [true,false]) {
    const r = start(['wolf','citizen','medium','citizen'],{firstAttack:false,skipTie,publicVotes:false});
    openAt(r,r.clock.endsAt+grace.graceMs);
    discussion(r);
    openAt(r);
    action(r,'A','wolfVote',{target:'B'});
    action(r,'B','wolfVote',{target:'A'});
    assert.equal(werewolfView(r,'A').logs.some(l=>l.text.includes(' → ')),false);
    closeVote(r);
    assert.equal(r.phase,'voteResult');
    assert.equal(r.voteResult.retry,true);
    assert.ok(!Object.hasOwn(r.voteResult,'ballots'));
    assert.equal(werewolfView(r,'A').logs.filter(l=>l.private).at(-1).text,'Aさん → Bさん');
    assert.equal(werewolfView(r,'C').logs.some(l=>l.text.includes(' → ')),false);
    openAt(r,r.resultEndsAt);
    openAt(r);
    assert.equal(r.revote,1);
    assert.deepEqual(werewolfView(r,'A').voteTargets,['B','C','D']);
    action(r,'A','wolfVote',{target:'C'});
    action(r,'B','wolfVote',{target:'D'});
    closeVote(r);
    assert.equal(r.voteResult.retry,false);
    assert.equal(r.voteResult.executed===null,skipTie);
  }
});

test('all abstain, formal departure without a timer, and first-day skip remain playable',()=>{
  const r = start(['wolf','citizen','seer','citizen'],{firstAttack:false,firstExecution:false,nightSeconds:null});
  openAt(r);
  night(r,'A','B');
  night(r,'B','A');
  night(r,'D','A');
  openAt(r,r.clock.startsAt,['C']);
  assert.ok(r.done.includes('C'));
  openAt(r,r.clock.closesAt,['C']);
  assert.equal(r.day,1);
  discussion(r);
  assert.equal(r.phase,'night');
  assert.equal(r.night,2);
  const abstain = start(['wolf','citizen','seer','citizen'],{firstAttack:false,skipTie:false});
  openAt(abstain,abstain.clock.endsAt+grace.graceMs);
  discussion(abstain);
  closeVote(abstain);
  assert.equal(abstain.voteResult.executed,null);
  assert.equal(abstain.voteResult.retry,false);
});

test('three win conditions and totals include deceased teammates',()=>{
  const r = start(['wolf','madman','fakeWolf','teruteru']);
  assert.equal(wolfWinner(r),null);
  r.dead = ['A'];
  assert.equal(wolfWinner(r),'citizen');
  assert.equal(wolfWinner(r,'D'),'teruteru');
  r.dead = ['C','D'];
  assert.equal(wolfWinner(r),'wolf');
  r.dead = ['A','D'];
  r.winner = 'citizen';
  const totals = {C:9};
  applyWolfPoints(r,totals);
  assert.deepEqual(r.scores.C,{won:true,earned:3,total:12});
  r.winner = 'teruteru';
  applyWolfPoints(r,totals);
  assert.deepEqual(r.scores.D,{won:true,earned:7,total:7});
});

test('medium sees black for fake wolf, while death revelation remains scoped to the deceased',()=>{
  const r = start(['wolf','medium','fakeWolf','citizen','citizen','betrayer'],{firstAttack:false,revealDead:true});
  openAt(r,r.clock.endsAt+grace.graceMs);
  discussion(r);
  openAt(r);
  action(r,'A','wolfVote',{target:'C'});
  closeVote(r);
  assert.equal(r.voteResult.executed,'C');
  assert.equal(werewolfView(r,'C').roles.A,'wolf');
  assert.equal(werewolfView(r,'A').roles,undefined);
  assert.equal(werewolfView(r,'guest').roles,undefined);
  openAt(r,r.resultEndsAt);
  openAt(r);
  night(r,'A','D');
  night(r,'B','A');
  night(r,'D','A');
  night(r,'E','A');
  night(r,'F','A');
  closeNight(r);
  assert.match(werewolfView(r,'B').logs.find(log=>log.text.includes('霊媒結果')).text,/Cさんは人狼です/);
  assert.ok(!werewolfView(r,'F').logs.some(log=>log.text.includes('霊媒結果')));
});
