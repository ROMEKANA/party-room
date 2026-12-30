import test from 'node:test';
import assert from 'node:assert/strict';
import {harness} from '../scripts/test-support/online.mjs';
import {serverGames} from '../server/entry.js';
import {ROOM_DEFAULTS} from '../shared/core/room-settings.js';
import {ADVANCED_MEMORY_BATTLE,BATTLE,BLACK_WHITE_WAR,CIRCLE,FOUR,GAME_IDS,HINT_GAME,JOB_BATTLE,
  MEMORY_BATTLE,NUMBER_CLASH,NUMBER_WAVELENGTH,PERSONAL_QUIZ,TIER,UNANIMOUS_GAME,WEREWOLF} from '../web/games.js';

const changes = {
  [TIER]:{mode:2,mode1Lives:8,mode2Target:90,nominatedSetter:'B',nominatedParent:'C',peekBoardWhileTyping:false},
  [CIRCLE]:null,
  [BATTLE]:{mode:'teams',hp:5,resultMs:3000,bossId:'B'},
  [JOB_BATTLE]:{mode:'teams',seconds:null,resultMs:3000},
  [NUMBER_CLASH]:{handSize:15,carryExtreme:false,revealMs:2500},
  [FOUR]:{starter:'C',size:9,dropMs:900},
  [WEREWOLF]:{roles:{wolf:0,seer:0,knight:1},publicVotes:false,discussionSeconds:null,wolfPoints:9},
  [MEMORY_BATTLE]:{hp:500,traps:false,trapDamage:90,revealMs:3000},
  [ADVANCED_MEMORY_BATTLE]:{hp:50,traps:false,trapDamage:0,flipMs:360},
  [BLACK_WHITE_WAR]:{mode:'sealed',oppositeOnly:true,seconds:null,judgmentMs:3000},
  [HINT_GAME]:{answerer:'A',setter:'B',seconds:null,answerSeconds:45},
  [UNANIMOUS_GAME]:{mode:'distinct',setter:'C',seconds:null},
  [PERSONAL_QUIZ]:{nominatedParent:'C',seconds:null,setterAnswers:false},
  [NUMBER_WAVELENGTH]:{mode:'telepathy',lifeMode:'endless',lives:9,cardsPerPlayer:3,setter:'B',answerSeconds:null,revealSeconds:30},
};

async function ok(player,type,fields) {
  const response = await player.send(type,fields);
  assert.equal(response.status,200,response.error ?? type);
  return response.state;
}

async function choose(host,id) {
  await ok(host,'browse',{choice:id});
  return ok(host,'choose',{choice:id});
}

function resetPayload(state,type) {
  return {id:crypto.randomUUID(),type,scope:state.scope,game:state.game,hostEpoch:state.hostEpoch,
    round:state.round?.id ?? null,version:state.round?.version ?? 0};
}

const reset = (h,actor,type,state)=>h.req('action',resetPayload(state,type),actor.token);

test('all registered games recover their own defaults and synchronize the saved settings',async t=>{
  assert.deepEqual(Object.keys(changes).sort(),[...GAME_IDS].sort());
  for (const id of GAME_IDS) await t.test(id,async t=>{
    const h = harness();
    t.after(()=>h.sqlite.close());
    const host = await h.join('A');
    const guest = await h.join('B');
    await h.join('C');
    await h.join('D');
    const otherId = id === TIER ? NUMBER_CLASH : TIER;
    await choose(host,otherId);
    await ok(host,'settings',{settings:otherId === TIER ? {mode1Lives:9} : {handSize:15}});
    const otherKey = serverGames.get(otherId).settings.storageKey;
    await ok(host,'lobby');
    const fresh = await choose(host,id);
    await ok(host,'commonSettings',{minutes:300,readyMs:2500,graceMs:1600});
    const settings = serverGames.get(id).settings;
    const key = settings?.storageKey;
    if (settings) {
      await ok(host,'settings',{settings:changes[id]});
      assert.notDeepEqual(settings.read(h.raw()),settings.read({...h.raw(),[key]:undefined}));
    }
    if (id === TIER) {
      await ok(host,'settings',{settings:{mode:3}});
      assert.equal(h.raw().nominees[2].setter,'B');
    }
    if (id === BATTLE || id === JOB_BATTLE) await ok(host,'battleSwap',{pink:'A',blue:'C'});
    const before = await host.state();
    const saved = h.raw();
    if (id === WEREWOLF) assert.match(before.startProblem,/人狼を1人以上/);
    const result = await reset(h,host,'resetGameSettings',before);
    assert.equal(result.status,200,result.error);
    assert.equal(result.state.scope,before.scope);
    assert.equal(result.state.startProblem,fresh.startProblem);
    assert.deepEqual(result.state.players,before.players);
    assert.deepEqual(result.state.common,before.common);
    assert.deepEqual(h.raw()[otherKey],saved[otherKey]);
    if (settings) {
      const expected = settings.read({...saved,[key]:undefined});
      assert.deepEqual(settings.read(h.raw()),expected);
      if (id === TIER) assert.deepEqual(h.raw().nominees,{});
      if (id === FOUR) {
        assert.equal(Object.hasOwn(h.raw()[key],'starter'),false);
        assert.equal(result.state.fourSettings.starter,'A');
      }
      if (id === WEREWOLF) assert.deepEqual(result.state.wolfSettings.roles,{wolf:1,seer:1});
      if (id === MEMORY_BATTLE) assert.equal(result.state.memorySettings.hp,100);
      if (id === ADVANCED_MEMORY_BATTLE) assert.equal(result.state.memorySettings.hp,150);
      if (id === BATTLE || id === JOB_BATTLE) {
        assert.equal(Object.hasOwn(h.raw(),id === BATTLE ? 'battleTeams' : 'jobBattleTeams'),false);
        assert.deepEqual(result.state.battle.teams,{pink:['A','B'],blue:['C','D']});
        assert.equal(result.state.battle.settings.mode,'royale');
      }
      const guestState = await guest.state();
      const returned = await h.join('B');
      const rejoinedState = await returned.state();
      const projectedKey = id === BATTLE || id === JOB_BATTLE ? 'battle' :
        id === MEMORY_BATTLE || id === ADVANCED_MEMORY_BATTLE ? 'memorySettings' : key;
      assert.deepEqual(guestState[projectedKey],result.state[projectedKey]);
      assert.deepEqual(rejoinedState[projectedKey],result.state[projectedKey]);
    }
  });
});

test('reset revalidates host tenure, screen and match and deduplicates retries',async t=>{
  const h = harness();
  t.after(()=>h.sqlite.close());
  const host = await h.join('A');
  const guest = await h.join('B');
  const lobby = await ok(host,'commonSettings',{minutes:300});
  const screen = await choose(host,UNANIMOUS_GAME);
  const changed = await ok(host,'settings',{settings:{mode:'distinct'}});
  for (const type of ['resetGameSettings','resetCommonSettings']) {
    assert.equal((await reset(h,guest,type,changed)).status,403);
  }
  assert.equal((await reset(h,host,'resetCommonSettings',lobby)).code,'stale');
  await ok(host,'transfer',{player:'B'});
  assert.equal((await reset(h,host,'resetGameSettings',screen)).status,403);
  await ok(guest,'transfer',{player:'A'});
  assert.equal((await reset(h,host,'resetGameSettings',screen)).code,'stale');
  const current = await host.state();
  const payload = resetPayload(current,'resetGameSettings');
  assert.equal((await h.req('action',payload,host.token)).status,200);
  await ok(host,'settings',{settings:{mode:'distinct'}});
  assert.equal((await h.req('action',payload,host.token)).state.unanimousSettings.mode,'distinct');
  const started = await ok(host,'start');
  for (const type of ['resetGameSettings','resetCommonSettings']) {
    assert.equal((await reset(h,host,type,current)).code,'stale');
    assert.equal((await reset(h,host,type,started)).status,409);
  }
  assert.equal((await ok(host,'commonSettings',{minutes:60})).common.historyMinutes,60);
  assert.equal((await host.send('commonSettings',{readyMs:500})).status,409);
  assert.equal(h.raw().unanimousSettings.mode,'distinct');
});

test('a simultaneous start and reset agree on the settings saved in the match',async t=>{
  const h = harness();
  t.after(()=>h.sqlite.close());
  const host = await h.join('A');
  await h.join('B');
  await choose(host,UNANIMOUS_GAME);
  const changed = await ok(host,'settings',{settings:{mode:'distinct'}});
  const [resetResult,started] = await Promise.all([
    reset(h,host,'resetGameSettings',changed),
    h.req('action',resetPayload(changed,'start'),host.token),
  ]);
  assert.equal(started.status,200,started.error);
  assert.ok([200,409].includes(resetResult.status));
  const expected = resetResult.status === 200 ? 'match' : 'distinct';
  assert.equal(h.raw().round.settings.mode,expected);
  assert.equal(h.raw().unanimousSettings.mode,expected);
});

test('reset on a result preserves the finished round, cumulative score and in-retention history',async t=>{
  const h = harness();
  t.after(()=>h.sqlite.close());
  const host = await h.join('A');
  const guest = await h.join('B');
  await choose(host,UNANIMOUS_GAME);
  await ok(host,'settings',{settings:{mode:'distinct',seconds:null,setter:'A'}});
  await ok(host,'commonSettings',{minutes:300,readyMs:500,graceMs:400});
  await ok(host,'start');
  await ok(host,'unanimousTopic',{source:'custom',text:'色'});
  h.advance(500);
  const active = await host.state();
  await ok(host,'unanimousAnswer',{turn:active.round.turn,text:'赤'});
  await ok(guest,'unanimousAnswer',{turn:active.round.turn,text:'青'});
  h.advance(400);
  await ok(host,'unanimousReveal',{player:null});
  const result = await ok(host,'unanimousJudge',{success:true});
  assert.equal(result.unanimousScore.total,1);
  const historyId = result.round.id;
  const saved = await guest.history(historyId);
  assert.equal(saved.status,200);
  const copy = h.sqlite.prepare('SELECT summary,snapshot FROM round_history WHERE id=?').get(historyId);
  const expiredId = crypto.randomUUID();
  h.sqlite.prepare('INSERT INTO round_history (id,ended_at,summary,snapshot) VALUES (?,?,?,?)')
    .run(expiredId,saved.record.endedAt - 180*60_000,copy.summary,copy.snapshot);
  const gameReset = await reset(h,host,'resetGameSettings',result);
  assert.equal(gameReset.status,200,gameReset.error);
  assert.deepEqual(gameReset.state.unanimousSettings,{mode:'match',setter:null,seconds:60,flipMs:240});
  assert.deepEqual(gameReset.state.round,result.round);
  assert.deepEqual(gameReset.state.unanimousScore,result.unanimousScore);
  assert.equal(h.sqlite.prepare('SELECT count(*) AS count FROM round_history').get().count,2);
  const commonReset = await reset(h,host,'resetCommonSettings',gameReset.state);
  assert.equal(commonReset.status,200,commonReset.error);
  assert.deepEqual(commonReset.state.common,ROOM_DEFAULTS);
  assert.deepEqual(commonReset.state.round,result.round);
  assert.deepEqual(commonReset.state.unanimousScore,result.unanimousScore);
  assert.deepEqual(commonReset.state.unanimousSettings,gameReset.state.unanimousSettings);
  assert.deepEqual((await guest.history(historyId)).record,{...saved.record,
    expiresAt:saved.record.endedAt+ROOM_DEFAULTS.historyMinutes*60_000});
  assert.equal(h.sqlite.prepare('SELECT count(*) AS count FROM round_history').get().count,1);
  assert.deepEqual((await guest.state()).common,ROOM_DEFAULTS);
});
