import {ACTIONS,BATTLE_CHOICES,BOSS_STATS,actionCost,actionTargets,areEnemies,attackDamage,availableActions,canUseAction,energyLimit} from '../web/battle-rules.js';
import {FAMILIAR,JOBS,JOB_BATTLE_FIXED,JOB_CANDIDATE_COUNT,NEW_BATTLE_JOBS_VERSION} from '../web/battle-jobs.js';
import {shuffle} from './draw.js';
import {requireGame} from './room.js';
import {acceptsTimedMove,advanceTimedSelection,allTimedPlayersReady,beginTimedTurn,recordTimedMove,turnGrace} from './timed-turn.js';

function fallbackMove(round,player) {
  const kind = player.job !== 'magicKnight' ? 'charge' :
    canUseAction(round,player,'chargeGuard') ? 'chargeGuard' : 'wait';
  return {kind,target:null};
}

export function battleStartProblem(settings, players) {
  const count = players.length;
  if (settings.mode === 'boss') {
    if (count !== 4) return 'ボス戦には接続中のプレイヤーが4人必要です。';
    if (settings.bossId !== null && !players.some(player => player.id === settings.bossId)) {
      return '接続中のプレイヤーをボスに指定してください。';
    }
  }
  if (settings.mode === 'teams' && (count < 4 || count % 2 !== 0)) {
    return 'チーム戦には接続中のプレイヤーが4・6・8・10人必要です。';
  }
  return count < 2 ? '開始には接続中のプレイヤーが2人以上必要です。' : '';
}

export function battleSettings(current, patch, ids, withJobs = false) {
  requireGame(patch && typeof patch === 'object' && !Array.isArray(patch),'設定が無効です。',400);
  for (const [key,value] of Object.entries(patch)) {
    requireGame(!withJobs || (key !== 'bossId' && !Object.hasOwn(JOB_BATTLE_FIXED,key) &&
      !(key === 'mode' && value === 'boss')),'このゲームでは設定を変更できません。',400);
    const valid = key === 'bossId' ? value === null || ids.includes(value) :
      Object.hasOwn(BATTLE_CHOICES,key) && BATTLE_CHOICES[key].includes(value);
    requireGame(valid,'設定値が範囲外です。',400);
  }
  return {...current,...patch};
}

function nextTurn(round, now) {
  beginTimedTurn(round,now);
  round.reviewUntil = null;
}

export function startBattle(ids, settings, teams, now, withJobs = false, timing) {
  const boss = !withJobs && settings.mode === 'boss' ? settings.bossId ?? shuffle(ids)[0] : null;
  const match = {
    id:crypto.randomUUID(), ids, version:0, turn:0, settings:{...settings}, timing:turnGrace(timing), boss, previous:null, outcome:null,
    players:ids.map(id => {
      const team = settings.mode === 'teams' ? (teams.pink.includes(id) ? 'pink' : 'blue') :
        boss !== null ? (id === boss ? 'boss' : 'party') : null;
      const maxHp = withJobs ? settings.maxHp : id === boss ? settings.hp * BOSS_STATS.hpMultiplier : settings.hp;
      return {id,team,maxHp,hp:withJobs ? settings.hp : maxHp,energy:0,defense:0};
    }),
  };
  if (withJobs) {
    match.withJobs = true;
    match.jobRulesVersion = NEW_BATTLE_JOBS_VERSION;
    match.phase = 'jobs';
    match.moves = {};
    match.jobDraft = ids.map(() => ({candidates:shuffle(Object.keys(JOBS)).slice(0,JOB_CANDIDATE_COUNT),chosen:null}));
  } else nextTurn(match,now);
  return match;
}

export function selectBattleJob(round, id, job, now) {
  requireGame(round.phase === 'jobs','職業選択は終了しました。');
  const draft = round.jobDraft[round.ids.indexOf(id)];
  requireGame(draft,'観戦中は職業を選べません。',403,'forbidden');
  requireGame(draft.chosen === null,'職業は確定済みです。');
  requireGame(draft.candidates.includes(job),'候補から職業を選んでください。',400);
  draft.chosen = job;
  round.version++;
  if (round.jobDraft.some(entry => entry.chosen === null)) return;
  for (const [index, player] of round.players.entries()) {
    player.job = round.jobDraft[index].chosen;
    const bonus = JOBS[player.job].hpBonus ?? 0;
    player.hp += bonus;
    player.maxHp += bonus;
    player.cursed = false;
  }
  delete round.jobDraft;
  nextTurn(round,now);
}

function validatedMove(round, player, move) {
  if (!move || !canUseAction(round,player,move.kind)) return null;
  const target = ACTIONS[move.kind].target;
  if (target && !actionTargets(round,player,move.kind).includes(move.target)) return null;
  return {kind:move.kind,target:target ? move.target : null};
}

export function submitBattleMove(round, playerId, request, now) {
  requireGame(round && request.turn === round.turn,'次のターンが始まりました。',409,'battleClosed');
  requireGame(acceptsTimedMove(round,request.turn,now),'このターンの受付は終了しました。',409,'battleClosed');
  const player = round.players.find(entry => entry.id === playerId);
  requireGame(player?.hp > 0,'観戦中は行動できません。',403,'forbidden');
  recordTimedMove(round,playerId,request.sequence,()=>{
    const move = validatedMove(round,player,{kind:request.kind,target:request.target});
    requireGame(move,'現在選べない行動です。',409,'battleInvalid');
    return move;
  },'行動順序');
}

export function advanceBattle(round, now, departed) {
  if (round.phase === 'result' || round.phase === 'jobs') return;
  if (round.phase === 'review') {
    if (now >= round.reviewUntil) nextTurn(round,now);
    return;
  }
  const allReady = () => allTimedPlayersReady(round,departed,round.players.filter(player=>
    player.hp > 0 && (player.job !== 'magicKnight' ||
      availableActions(round,player).some(kind=>canUseAction(round,player,kind)))).map(p=>p.id));
  if (!advanceTimedSelection(round,now,allReady)) return;
  const resolved = resolveBattleTurn(round);
  round.players = resolved.players;
  if (resolved.familiars.length) round.familiars = resolved.familiars;
  else delete round.familiars;
  round.previous = {turn:round.turn,actions:resolved.actions,
    ...(resolved.familiarResults.length ? {familiars:resolved.familiarResults} : {})};
  round.outcome = resolved.outcome;
  round.moves = {};
  round.phase = round.outcome ? 'result' : 'review';
  round.reviewUntil = now + round.settings.resultMs;
  round.version++;
}

export function resolveBattleTurn(round) {
  const living = round.players.filter(player => player.hp > 0);
  const moves = new Map(living.map(player => [
    player.id, validatedMove(round,player,Object.hasOwn(round.moves,player.id) ? round.moves[player.id] : null) ??
      fallbackMove(round,player),
  ]));
  const guards = new Set();
  const covers = new Set();
  const gifts = new Map();
  const roster = new Map(round.players.map(player=>[player.id,player]));
  const byId = new Map(living.map(player=>[player.id,player]));
  const dueFamiliars = (round.familiars ?? []).filter(familiar=>familiar.turn <= round.turn);
  const canFamiliarAttack = ({owner,target}) => byId.has(target) && areEnemies(roster.get(owner),byId.get(target));
  const outgoing = new Map();
  for (const player of living) {
    const {kind,target} = moves.get(player.id);
    if (ACTIONS[kind].guard) guards.add(player.id);
    if (kind === 'cover') covers.add(target);
    if (kind === 'give') gifts.set(target,(gifts.get(target) ?? 0)+1);
    if (kind === 'strike' || kind === 'pierce') outgoing.set(player.id,[target]);
    if (kind === 'sweep') outgoing.set(player.id,living.filter(other => areEnemies(player,other)).map(other => other.id));
  }

  const hits = new Map();
  const effects = new Map();
  const guardSuccess = new Set();
  const addHit = (target,source,damage,kind,effect) => {
    const list = hits.get(target) ?? [];
    list.push({source,damage,kind,effect});
    hits.set(target,list);
  };
  const addEffect = (source,effect) => {
    const list = effects.get(source) ?? [];
    list.push(effect);
    effects.set(source,list);
  };
  const threatened = new Set(dueFamiliars.filter(canFamiliarAttack).map(familiar=>familiar.target));
  for (const [source,targets] of outgoing) {
    if (byId.get(source).job !== 'magicKnight') {
      for (const target of targets) threatened.add(target);
    }
  }
  for (const [source,targets] of outgoing) {
    if (byId.get(source).job === 'magicKnight' && threatened.has(source)) {
      outgoing.delete(source);
      for (const target of targets) addEffect(source,{target,result:'interrupted'});
    }
  }
  const sweeps = living.filter(player=>outgoing.has(player.id) && moves.get(player.id).kind === 'sweep');
  const magicKnightPair = (a,b) => a.job === 'magicKnight' && b.job === 'magicKnight';
  const canceled = sweeps.some(one=>sweeps.some(other=>areEnemies(one,other) && !magicKnightPair(one,other)));

  function resolveAttack(source,target,kind,cancel) {
    if (cancel) return {target,result:'cancel'};
    if (guards.has(target) && kind !== 'pierce') {
      guardSuccess.add(target);
      return {target,result:'block'};
    }
    if (covers.has(target)) return {target,result:'block'};
    if (kind !== 'sweep' && moves.get(target).kind === 'counter') {
      if (kind === 'familiar') addEffect(target,{result:'counterFamiliar'});
      else addHit(source,target,JOBS[byId.get(target).job].counterDamage,'counter');
      return {target,result:'countered'};
    }
    const amount = kind === 'familiar' ? FAMILIAR.damage : attackDamage(byId.get(source),kind);
    const effect = {target,result:'hit',amount};
    addHit(target,source,amount,kind,effect);
    return effect;
  }

  for (const [source,targets] of outgoing) {
    const {kind} = moves.get(source);
    for (const target of targets) {
      const reciprocal = outgoing.get(target)?.includes(source);
      const cancel = canceled || (reciprocal && !magicKnightPair(byId.get(source),byId.get(target)));
      addEffect(source,resolveAttack(source,target,kind,cancel));
    }
  }
  const familiarResults = dueFamiliars.map(familiar=>{
    const {owner,target} = familiar;
    if (!canFamiliarAttack(familiar)) return {owner,target,result:'miss'};
    const targetSweeps = outgoing.has(target) && moves.get(target).kind === 'sweep';
    const effect = resolveAttack(owner,target,'familiar',canceled || targetSweeps);
    // Keep this exact object for the public result so the hit cap can update it.
    return Object.assign(effect,{owner});
  });

  const order = (a,b) => a < b ? -1 : a > b ? 1 : 0;
  const hitCap = round.settings.hitCap ?? Infinity;
  const damage = new Map();
  for (const [target,list] of hits) {
    list.sort((a,b) => b.damage-a.damage || order(a.source,b.source) ||
      Number(a.kind === 'familiar')-Number(b.kind === 'familiar'));
    let total = 0;
    for (const [index,hit] of list.entries()) {
      const applied = index < hitCap;
      if (applied) total += hit.damage;
      if (hit.kind === 'counter') {
        addEffect(hit.source,{target,result:'counter',amount:applied ? hit.damage : 0});
      } else if (!applied) {
        Object.assign(hit.effect,{result:'capped',amount:0});
      }
    }
    damage.set(target,total);
  }

  const heals = new Map();
  const healingMoves = [];
  const familiars = (round.familiars ?? []).filter(familiar=>familiar.turn > round.turn);
  const curses = new Set();
  const remaining = new Map();
  const gains = new Map();
  const stolen = new Map();
  for (const player of living) {
    const {kind,target} = moves.get(player.id);
    const job = JOBS[player.job];
    const cap = energyLimit(round.settings,player);
    remaining.set(player.id,Math.min(cap,player.energy)-actionCost(player,kind));
    const charge = kind === 'chargeGuard' ? ACTIONS.chargeGuard.charge :
      kind === 'charge' ? (job?.charge ?? (player.team === 'boss' ? BOSS_STATS.charge : 1)) : 0;
    const guardGain = guardSuccess.has(player.id) ? job?.guardEnergy ?? 0 : 0;
    gains.set(player.id,charge+guardGain+(gifts.get(player.id) ?? 0));
    if (guardGain) addEffect(player.id,{target:player.id,result:'guardEnergy',amount:Math.min(guardGain,cap-player.energy)});
    if (kind === 'heal') {
      healingMoves.push({id:player.id,target,amount:job.healing});
    }
    if (kind === 'strike' && job?.drainHealing && effects.get(player.id)?.some(effect=>effect.result === 'hit')) {
      healingMoves.push({id:player.id,target:player.id,amount:job.drainHealing});
    }
    if (kind === 'summon') {
      familiars.push({owner:player.id,target,turn:round.turn+1});
      addEffect(player.id,{result:'summoned'});
    }
    if (kind === 'curse') {
      curses.add(target);
      addEffect(player.id,{target,result:'curse'});
    }
  }

  if (round.withJobs) {
    // Allocate steals from post-cost energy. Incoming gains cannot fund another steal.
    for (const source of [...byId.keys()].sort(order)) {
      const {kind,target} = moves.get(source);
      const steal = JOBS[byId.get(source).job]?.steal;
      if (!steal || kind !== 'strike' || !effects.get(source)?.some(effect=>['hit','capped'].includes(effect.result))) continue;
      const cap = energyLimit(round.settings,byId.get(source));
      const capacity = Math.max(0,cap-remaining.get(source)-gains.get(source));
      const amount = Math.min(steal,remaining.get(target),capacity);
      if (!amount) continue;
      remaining.set(target,remaining.get(target)-amount);
      stolen.set(source,amount);
      addEffect(source,{target,result:'steal',amount});
    }
    for (const {id,target,amount} of healingMoves.sort((a,b)=>order(a.id,b.id))) {
      const player = byId.get(target);
      const afterDamage = player.hp-(damage.get(target) ?? 0);
      const alreadyHealed = heals.get(target) ?? 0;
      const applied = afterDamage > 0 ? Math.min(amount,Math.max(0,player.maxHp-afterDamage-alreadyHealed)) : 0;
      heals.set(target,alreadyHealed+applied);
      addEffect(id,{target,result:'heal',amount:applied});
    }
  }

  const outcomes = new Map();
  const players = round.players.map(player => {
    const move = moves.get(player.id);
    if (!move) return player;
    const action = ACTIONS[move.kind];
    const nextHp = player.hp-(damage.get(player.id) ?? 0);
    const hp = Math.max(0,round.withJobs ? Math.min(player.maxHp,nextHp+(heals.get(player.id) ?? 0)) : nextHp);
    const energy = Math.min(energyLimit(round.settings,player),
      remaining.get(player.id)+gains.get(player.id)+(stolen.get(player.id) ?? 0));
    const defense = action.defense ? player.defense+1 : 0;
    outcomes.set(player.id,{...move,target:move.kind === 'summon' ? null : move.target,effects:effects.get(player.id) ?? [],
      hpDelta:hp-player.hp,energyDelta:energy-player.energy,eliminated:hp === 0});
    return {...player,hp,energy,defense,...(round.withJobs ? {cursed:curses.has(player.id)} : {})};
  });
  const survivors = players.filter(player => player.hp > 0);
  const sides = new Set(survivors.map(player => player.team ?? player.id));
  const outcome = sides.size === 0 ? {draw:true} :
    sides.size === 1 && !familiars.length ?
      {draw:false,winner:survivors[0].team === null ? survivors[0].id : null,team:survivors[0].team} : null;
  return {players,actions:Object.fromEntries(outcomes),outcome,familiars:outcome ? [] : familiars,familiarResults};
}

export function battleView(round, id, roster = []) {
  const {id:match,version,turn,phase,settings,boss,previous,outcome,startsAt,endsAt,reviewUntil} = round;
  const current = id !== null && Object.hasOwn(round.moves,id) ? round.moves[id] : null;
  return {
    id:match,version,turn,phase,settings,boss,previous,outcome,startsAt,endsAt,reviewUntil,
    ...(round.withJobs ? {withJobs:true} : {}),
    ...(round.familiars?.length ? {familiars:round.familiars.map(({owner,target})=>
      owner === id ? {owner,target} : {owner})} : {}),
    ...(phase === 'jobs' ? {
      jobDraft:round.jobDraft[round.ids.indexOf(id)] ?? null,
      jobsReady:round.jobDraft.filter(entry=>entry.chosen !== null).length,
    } : {}),
    players:round.players.map((player,index) => {
      const display = roster[index];
      return {...player,maxEnergy:energyLimit(settings,player),color:round.colors?.[index],avatarId:display?.avatarId,
        online:display?.online ?? false,submitted:Object.hasOwn(round.moves,player.id)};
    }),
    ownMove:current,
  };
}

export function battleHistorySnapshot(round,roster) {
  const {settings,players,boss,previous} = battleView(round,null);
  const {turn,outcome,jobRulesVersion} = round;
  return {
    overview:{mode:settings.mode,turn,outcome,...(jobRulesVersion ? {jobRulesVersion} : {})},
    details:{settings,players,boss,previous,roster},
  };
}
