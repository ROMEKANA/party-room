import test from 'node:test';
import assert from 'node:assert/strict';
import {battleView,selectBattleJob,resolveBattleTurn,startBattle,submitBattleMove} from '../server/games/battle-series/battle.js';
import {BATTLE_DEFAULTS,actionTargets,availableActions,canUseAction} from '../shared/games/battle-series/battle-rules.js';
import {JOBS,JOB_BATTLE_FIXED,JOB_CANDIDATE_COUNT} from '../shared/games/battle-series/battle-jobs.js';

import {TURN_GRACE_DEFAULTS} from '../shared/core/time-settings.js';

const ids = ['a','b','c','d','e','f'];
const teams = {pink:['a','b','c'],blue:['d','e','f']};
function start(mode = 'royale',settings = {},players = ids) {
  return startBattle(players,{...BATTLE_DEFAULTS,...JOB_BATTLE_FIXED,mode,...settings},teams,100,true);
}
function round(mode,stats,settings) {
  const match = start(mode,settings);
  for (const [index,id] of ids.entries()) {
    const job = stats[id]?.job ?? 'heavy';
    match.jobDraft[index].candidates = [job];
    selectBattleJob(match,id,job,100);
  }
  for (const p of match.players) Object.assign(p,{energy:3},stats[p.id]);
  return match;
}
function resolve(match,actions) {
  const moves = Object.fromEntries(Object.entries(actions).map(([id,[kind,target]])=>[id,{kind,target}]));
  return resolveBattleTurn({...match,moves});
}
const player = (match,id) => match.players.find(p=>p.id === id);
const stats = (match,id) => {
  const {hp,energy} = player(match,id);
  return [hp,energy];
};

test('drafts are independent, sampled without replacement, private and fixed until simultaneous reveal',()=>{
  assert.equal(Object.keys(JOBS).length,13);
  const match = start();
  for (const {candidates} of match.jobDraft) {
    assert.equal(candidates.length,JOB_CANDIDATE_COUNT);
    assert.equal(new Set(candidates).size,candidates.length);
    assert.ok(candidates.every(job=>Object.hasOwn(JOBS,job)));
  }
  assert.notStrictEqual(match.jobDraft[0].candidates,match.jobDraft[1].candidates);
  assert.equal(battleView(match,'watcher').jobDraft,null);
  const [a,b] = match.jobDraft;
  b.candidates = [...a.candidates];
  const chosen = a.candidates[0];
  assert.throws(()=>selectBattleJob(match,'a','invalid',100));
  assert.throws(()=>selectBattleJob(match,'watcher',chosen,100));
  selectBattleJob(match,'a',chosen,100);
  assert.throws(()=>selectBattleJob(match,'a',chosen,100));
  assert.equal(battleView(match,'b').jobDraft.chosen,null);
  assert.ok(battleView(match,'b').players.every(p=>p.job === undefined));
  for (const [i,id] of ids.entries()) {
    if (i) selectBattleJob(match,id,match.jobDraft[i].candidates[0],500);
  }
  assert.equal(match.phase,'prepare');
  assert.equal(match.turn,1);
  assert.equal(match.startsAt,500+TURN_GRACE_DEFAULTS.readyMs);
  assert.equal(player(match,'a').job,player(match,'b').job);
  assert.equal(battleView(match,null).jobDraft,undefined);
  assert.equal(battleView(match,null).players[0].job,chosen);
});

test('warrior damage takes precedence over lesser and equal hits, and heavy and counter HP apply',()=>{
  const match = round('teams',{a:{job:'warrior'},b:{job:'warrior'},c:{job:'swordsman'}});
  assert.deepEqual(match.players.map(p=>p.maxHp),[3,3,2,5,5,5]);
  const actions = {a:['strike','d'],b:['strike','d'],c:['strike','d']};
  let result = resolve(match,actions);
  assert.equal(player(result,'d').hp,3);
  assert.deepEqual([result.actions.a.effects[0].result,result.actions.b.effects[0].result],['hit','capped']);
  const reordered = resolve({...match,players:[...match.players].reverse()},actions);
  assert.deepEqual(result.players,[...reordered.players].reverse());
  assert.deepEqual(result.actions,reordered.actions);
  result = resolve(match,{a:['sweep'],b:['strike','d'],c:['strike','d'],e:['guard']});
  assert.deepEqual(['d','e','f'].map(id=>player(result,id).hp),[3,5,4]);
  assert.deepEqual(result.actions.a.effects.map(e=>[e.result,e.amount]),[['capped',0],['block',undefined],['hit',1]]);
  assert.equal(player(result,'a').energy,0);
  assert.equal(resolve({...match,settings:{...match.settings,hitCap:null}},actions).players[3].hp,0);
});

test('hit cap counts each accepted hit in both job modes, with higher damage taking precedence',()=>{
  const cases = [
    [1,[1],1],[1,[2],2],[1,[1,1,1],1],[1,[1,2],2],
    [2,[1,2,1],3],[2,[2,2],4],[null,[1,1,2],4],
  ];
  for (const mode of ['royale','teams']) {
    for (const [hitCap,damages,total] of cases) {
      const attackers = ids.slice(0,damages.length);
      const jobs = Object.fromEntries(attackers.map((id,i)=>[id,{job:damages[i] === 2 ? 'warrior' : 'heavy'}]));
      const match = round(mode,jobs,{hitCap});
      const result = resolve(match,Object.fromEntries(attackers.map(id=>[id,['strike','d']])));
      assert.equal(player(result,'d').hp,5-total);
      const effects = attackers.map(id=>result.actions[id].effects[0]);
      assert.equal(effects.filter(e=>e.result === 'hit').length,Math.min(hitCap ?? Infinity,damages.length));
      assert.equal(effects.reduce((sum,e)=>sum+e.amount,0),total);
    }
  }
});

test('cleric targets only self and living allies, and heals only after surviving damage',()=>{
  const match = round('teams',{a:{job:'cleric',hp:1},b:{hp:0},c:{hp:1,maxHp:2}});
  assert.deepEqual(actionTargets(match,player(match,'a'),'heal'),['a','c']);
  const together = resolve(match,{a:['heal','c'],d:['strike','c']});
  assert.equal(player(together,'c').hp,0);
  assert.equal(together.actions.a.effects[0].amount,0);
  assert.equal(player(together,'a').energy,1);
  player(match,'c').hp = 2;
  const surviving = resolve(match,{a:['heal','c'],d:['strike','c']});
  assert.equal(player(surviving,'c').hp,2);
  assert.equal(surviving.actions.a.effects[0].amount,1);
  const full = resolve(match,{a:['heal','c']});
  assert.equal(full.actions.a.effects[0].amount,0);
  assert.equal(player(full,'b').hp,0);
  assert.equal(resolve(match,{a:['heal','b']}).actions.a.kind,'charge');
  const royale = round('royale',{a:{job:'cleric'}});
  assert.deepEqual(actionTargets(royale,player(royale,'a'),'heal'),['a']);
});

test('server rejects cleric healing with one energy and accepts it with two',()=>{
  const match = round('royale',{a:{job:'cleric',hp:1,energy:1}});
  match.phase = 'select';
  const move = {turn:1,sequence:1,kind:'heal',target:'a'};
  assert.throws(()=>submitBattleMove(match,'a',move,match.startsAt),{code:'battleInvalid'});
  player(match,'a').energy = 2;
  submitBattleMove(match,'a',move,match.startsAt);
  assert.deepEqual(stats(resolveBattleTurn(match),'a'),[2,0]);
});

test('counter costs energy whether it fires or not, counters pierce, and takes sweep damage',()=>{
  const match = round('teams',{a:{job:'swordsman'},d:{job:'assassin'}});
  const result = resolve(match,{a:['counter'],d:['pierce','a'],e:['strike','a'],f:['sweep']});
  assert.deepEqual(stats(result,'a'),[1,2]);
  assert.deepEqual(stats(result,'d'),[2,1]);
  assert.equal(player(result,'e').hp,4);
  assert.equal(result.actions.d.effects[0].result,'countered');
  assert.equal(result.actions.a.effects.filter(e=>e.result === 'counter').length,2);
  assert.deepEqual(stats(resolve(match,{a:['counter']}),'a'),[2,2]);
  assert.equal(player(result,'a').defense,1);
  assert.equal(canUseAction(match,{...player(match,'a'),defense:3},'counter'),false);
  assert.equal(canUseAction(match,{...player(match,'a'),energy:0},'counter'),false);
  const competition = round('teams',{a:{job:'swordsman'},b:{job:'warrior'}});
  const capped = resolve(competition,{a:['counter'],b:['strike','d'],d:['strike','a']});
  assert.equal(player(capped,'d').hp,3);
  assert.deepEqual(capped.actions.a.effects,[{target:'d',result:'counter',amount:0}]);
});

test('mage keeps its sweep cost while fighters cap charge and gifts at two and cannot sweep',()=>{
  const match = round('teams',{a:{job:'mage',energy:2},b:{job:'fighter',energy:0},c:{job:'fighter',energy:2}});
  const result = resolve(match,{a:['sweep'],c:['give','b']});
  assert.deepEqual(['a','b','c'].map(id=>player(result,id).energy),[0,2,1]);
  assert.ok(['d','e','f'].every(id=>player(result,id).hp === 4));
  assert.equal(player(resolve(match,{a:['give','c'],b:['guard'],c:['strike','d']}),'c').energy,2);
  assert.equal(player(resolve(match,{a:['give','c'],c:['guard']}),'c').energy,2);
  assert.equal(player(resolve(match,{}),'c').energy,2);
  assert.equal(player(battleView(match,'c'),'c').maxEnergy,2);
  const fighter = player(match,'c');
  assert.ok(!availableActions(match,fighter).includes('sweep'));
  match.phase = 'select';
  fighter.energy = 3; // A saved match may still have the old cap.
  assert.throws(()=>submitBattleMove(match,'c',{turn:1,sequence:1,kind:'sweep'},match.startsAt),{code:'battleInvalid'});
  assert.equal(player(resolve(match,{c:['strike','d']}),'d').hp,4);
});

test('pierce goes through guard but not cover or a reciprocal strike, and knights gain once',()=>{
  const match = round('teams',{a:{job:'knight',energy:1},d:{job:'assassin'}});
  const guarded = resolve(match,{a:['guard'],d:['pierce','a'],e:['strike','a'],f:['strike','a']});
  assert.deepEqual(stats(guarded,'a'),[2,2]);
  assert.equal(guarded.actions.a.effects.length,1);
  assert.deepEqual(stats(resolve(match,{a:['guard'],d:['pierce','a']}),'a'),[2,1]);
  assert.deepEqual(stats(resolve(match,{a:['guard']}),'a'),[3,1]);
  assert.equal(resolve(match,{b:['cover','a'],d:['pierce','a']}).actions.d.effects[0].result,'block');
  assert.equal(resolve(match,{a:['strike','d'],d:['pierce','a']}).actions.d.effects[0].result,'cancel');
});

test('thief moves post-cost energy, cannot cancel a submitted move, and cannot steal blocked hits or future gains',()=>{
  const match = round('teams',{a:{job:'thief',energy:1},b:{job:'thief',energy:1},d:{energy:2}});
  let result = resolve(match,{a:['strike','d'],b:['strike','d'],d:['strike','c']});
  assert.deepEqual(['a','b','d'].map(id=>player(result,id).energy),[1,0,0]);
  assert.equal(player(result,'c').hp,4);
  result = resolve(match,{a:['strike','d'],d:['guard']});
  assert.equal(player(result,'a').energy,0);
  const empty = round('royale',{a:{job:'thief'},b:{energy:0}});
  result = resolve(empty,{a:['strike','b']});
  assert.deepEqual([player(result,'a').energy,player(result,'b').energy],[2,1]);
  assert.equal(resolve(empty,{a:['sweep']}).actions.a.effects.some(e=>e.result === 'steal'),false);
});

test('curse restricts only normal guard for one turn and does not damage the target',()=>{
  const match = round('teams',{a:{job:'witch'},d:{job:'swordsman'}});
  const first = resolve(match,{a:['curse','d'],d:['guard']});
  assert.deepEqual(stats(first,'d'),[2,3]);
  assert.equal(first.actions.d.kind,'guard');
  const next = {...match,players:first.players};
  assert.equal(canUseAction(next,player(next,'d'),'guard'),false);
  assert.equal(canUseAction(next,player(next,'d'),'counter'),true);
  assert.equal(canUseAction(next,player(next,'d'),'cover'),true);
  const second = resolve(next,{d:['counter']});
  assert.equal(player(second,'d').cursed,false);
  assert.equal(canUseAction({...next,players:second.players},player(second,'d'),'guard'),true);
});

test('last living player or team wins, and simultaneous elimination draws',()=>{
  const royale = round('royale',{a:{job:'warrior'},b:{hp:2},c:{hp:0},d:{hp:0},e:{hp:0},f:{hp:0}});
  assert.equal(resolve(royale,{a:['strike','b']}).outcome.winner,'a');
  const team = round('teams',{a:{job:'warrior'},d:{hp:1},e:{hp:1},f:{hp:1}});
  assert.equal(resolve(team,{a:['sweep']}).outcome.team,'pink');
  const draw = round('royale',{a:{hp:1},b:{hp:1},c:{hp:1},d:{hp:0},e:{hp:0},f:{hp:0}});
  assert.deepEqual(resolve(draw,{a:['strike','b'],b:['strike','c'],c:['strike','a']}).outcome,{draw:true});
});

test('magic knight charge guard replaces both base actions and follows all guard restrictions',()=>{
  const match = round('teams',{a:{job:'magicKnight',energy:1},d:{job:'assassin'}});
  const knight = player(match,'a');
  assert.deepEqual(availableActions(match,knight),['chargeGuard','strike','sweep','cover','give']);
  const defended = resolve(match,{a:['chargeGuard'],d:['strike','a']});
  assert.deepEqual(stats(defended,'a'),[3,2]);
  assert.equal(player(defended,'a').defense,1);
  assert.equal(defended.actions.d.effects[0].result,'block');
  const pierced = resolve(match,{a:['chargeGuard'],d:['pierce','a']});
  assert.deepEqual(stats(pierced,'a'),[2,2]);
  assert.equal(resolve(match,{}).actions.a.kind,'chargeGuard');
  knight.energy = 3;
  assert.deepEqual(stats(resolve(match,{a:['chargeGuard']}),'a'),[3,3]);
  for (const restriction of [{cursed:true},{defense:match.settings.defenseLimit}]) {
    const blocked = {...knight,...restriction};
    assert.equal(canUseAction(match,blocked,'chargeGuard'),false);
    const result = resolve({...match,players:[blocked,...match.players.slice(1)]},{a:['chargeGuard'],d:['strike','a']});
    assert.deepEqual(stats(result,'a'),[2,3]);
    assert.equal(result.actions.a.kind,'wait');
    assert.equal(player(result,'a').defense,0);
  }
});

test('a non-knight attack interrupts the magic knight’s full move before reciprocal and sweep cancellation',()=>{
  const match = round('royale',{a:{job:'magicKnight'},b:{job:'magicKnight'}},{hitCap:2});
  const reciprocal = {a:['strike','b'],b:['strike','a']};
  const result = resolve(match,{...reciprocal,c:['strike','a']});
  assert.deepEqual([player(result,'a').hp,player(result,'b').hp],[1,3]);
  assert.equal(result.actions.a.effects[0].result,'interrupted');
  assert.equal(player(result,'a').energy,2);
  assert.equal(player(resolve({...match,settings:{...match.settings,hitCap:1}},{...reciprocal,c:['strike','a']}),'a').hp,2);
  const sweeps = {a:['sweep'],b:['sweep'],c:['sweep']};
  const all = resolve(match,sweeps);
  assert.deepEqual(all.players.map(p=>p.hp),[2,2,5,4,4,4]);
  assert.ok(all.actions.a.effects.every(effect=>effect.result === 'interrupted'));
  assert.equal(player(all,'a').energy,0);
  const reversed = resolve({...match,players:[...match.players].reverse()},sweeps);
  assert.deepEqual(all.players,[...reversed.players].reverse());
  player(match,'b').job = 'heavy';
  assert.deepEqual(resolve(match,reciprocal).players.slice(0,2).map(p=>p.hp),[2,3]);
});

test('magic knight pairs do not cancel their reciprocal strikes or sweeps',()=>{
  const match = round('royale',{a:{job:'magicKnight'},b:{job:'magicKnight'},c:{job:'magicKnight'}},{hitCap:2});
  const strikes = resolve(match,{a:['strike','b'],b:['strike','a'],c:['strike','a']});
  assert.deepEqual(strikes.players.slice(0,3).map(p=>p.hp),[1,2,3]);
  const sweeps = resolve(match,{a:['sweep'],b:['sweep'],c:['sweep']});
  assert.deepEqual(sweeps.players.map(p=>p.hp),[1,1,1,3,3,3]);
  const two = resolve(match,{a:['sweep'],b:['sweep'],c:['strike','d']});
  assert.deepEqual(two.players.map(p=>p.hp),[2,2,1,3,3,3]);
  const duel = round('royale',{a:{job:'magicKnight',hp:1},b:{job:'magicKnight',hp:1},
    c:{hp:0},d:{hp:0},e:{hp:0},f:{hp:0}});
  assert.deepEqual(resolve(duel,{a:['strike','b'],b:['strike','a']}).outcome,{draw:true});
});

test('summons reserve one private target, attack independently, and permit resummoning',()=>{
  const match = round('teams',{a:{job:'summoner'},b:{job:'summoner'},d:{job:'cleric'}});
  assert.deepEqual(actionTargets(match,player(match,'a'),'summon'),['d','e','f']);
  const summoned = resolve(match,{a:['summon','d'],b:['summon','e']});
  assert.equal(player(summoned,'a').energy,2);
  assert.equal(summoned.actions.a.target,null);
  assert.deepEqual(summoned.actions.a.effects,[{result:'summoned'}]);
  assert.deepEqual(summoned.familiars,[{owner:'a',target:'d',turn:2},{owner:'b',target:'e',turn:2}]);
  assert.deepEqual(summoned.familiarResults,[]);
  const next = {...match,turn:2,players:summoned.players,familiars:summoned.familiars};
  assert.deepEqual(battleView(next,'a').familiars,[{owner:'a',target:'d'},{owner:'b'}]);
  assert.deepEqual(battleView(next,null).familiars,[{owner:'a'},{owner:'b'}]);
  const fired = resolve(next,{a:['summon','f'],d:['strike','a'],e:['guard']});
  assert.deepEqual(stats(fired,'a'),[2,1]);
  assert.equal(player(fired,'d').hp,2);
  assert.deepEqual(fired.familiarResults,[
    {owner:'a',target:'d',result:'hit',amount:1},{owner:'b',target:'e',result:'block'},
  ]);
  assert.deepEqual(fired.familiars,[{owner:'a',target:'f',turn:3}]);
});

test('familiars interact with sweeps, cover, counters, the hit cap, and start-of-turn target availability',()=>{
  const match = round('teams',{a:{job:'summoner'},b:{job:'warrior'},c:{job:'summoner'},d:{job:'swordsman'}});
  match.familiars = [{owner:'a',turn:1,target:'d'},{owner:'c',turn:1,target:'e'}];
  const covered = resolve(match,{f:['cover','d'],e:['sweep']});
  assert.deepEqual(covered.familiarResults.map(e=>e.result),['block','cancel']);
  assert.equal(player(covered,'c').hp,2); // The sweep can still hit the summoner.
  const countered = resolve(match,{d:['counter']});
  assert.equal(countered.familiarResults[0].result,'countered');
  assert.equal(player(countered,'a').hp,3);
  assert.deepEqual(countered.actions.d.effects,[{result:'counterFamiliar'}]);
  const capped = resolve(match,{b:['strike','d']});
  assert.equal(capped.familiarResults[0].result,'capped');
  assert.equal(player(capped,'d').hp,0);
  const tie = resolve(match,{a:['strike','d']});
  assert.equal(tie.actions.a.effects[0].result,'hit');
  assert.equal(tie.familiarResults[0].result,'capped');
  match.familiars[1].target = 'b';
  player(match,'d').hp = 0;
  assert.deepEqual(resolve(match,{}).familiarResults.map(e=>e.result),['miss','miss']);
});

test('pending familiars can force an extra turn after their summoner is eliminated',()=>{
  const match = round('royale',{a:{job:'summoner',hp:1},b:{hp:1},c:{hp:0},
    d:{hp:0},e:{hp:0},f:{hp:0}});
  const summoned = resolve(match,{a:['summon','b'],b:['strike','a']});
  assert.equal(player(summoned,'a').hp,0);
  assert.equal(summoned.outcome,null);
  const next = {...match,turn:2,players:summoned.players,familiars:summoned.familiars};
  assert.deepEqual(resolve(next,{}).outcome,{draw:true});
  assert.equal(resolve(next,{b:['guard']}).outcome.winner,'b');
  assert.deepEqual(resolve(next,{}).familiars,[]);
});

test('vampire drains only applied strike damage and cannot survive a lethal hit by healing',()=>{
  const match = round('teams',{a:{job:'vampire',hp:2},b:{job:'warrior'},d:{job:'swordsman'}});
  const drained = resolve(match,{a:['strike','d'],e:['strike','a']});
  assert.deepEqual(stats(drained,'a'),[2,2]);
  assert.equal(drained.actions.a.effects.at(-1).amount,1);
  for (const actions of [
    {a:['strike','d'],d:['guard']},{a:['strike','d'],d:['counter']},{a:['strike','d'],d:['strike','a']},
    {a:['strike','d'],b:['strike','d']},{a:['sweep']},
  ]) {
    assert.ok(!resolve(match,actions).actions.a.effects.some(e=>e.result === 'heal'));
  }
  player(match,'a').hp = 1;
  const lethal = resolve(match,{a:['strike','d'],e:['strike','a']});
  assert.equal(player(lethal,'a').hp,0);
  assert.equal(lethal.actions.a.effects.at(-1).amount,0);
  player(match,'a').hp = 3;
  assert.equal(player(resolve(match,{a:['strike','d']}),'a').hp,3);
});
