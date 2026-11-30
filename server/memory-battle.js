import {ADVANCED_MEMORY_DEFAULTS,MEMORY_CARDS,MEMORY_CHOICES,MEMORY_DEFAULTS,MEMORY_TRAP} from '../web/memory-battle-rules.js';
import {requireGame,roundRoster} from './room.js';
import {acceptsTimedMove,advanceTimedSelection,beginTimedTurn,turnGrace} from './timed-turn.js';

import {beginMemoryBonus,blockMemoryDamage,chooseMemoryBonus,clearMemoryPowers,memoryBonusView,memoryEffects,placeMemoryTrap,shuffleMemoryBoard,startMemoryChallenge} from './memory-battle-effects.js';

export function memorySettingsKey(advanced) {
  return advanced ? 'advancedMemorySettings' : 'memorySettings';
}

export function memorySettingsFor(current,advanced) {
  return {...(advanced ? ADVANCED_MEMORY_DEFAULTS : MEMORY_DEFAULTS),...current};
}

export function updateMemorySettings(current,patch,advanced) {
  requireGame(patch && typeof patch === 'object' && !Array.isArray(patch),'設定が無効です。',400);
  for (const [key,value] of Object.entries(patch)) {
    requireGame(Object.hasOwn(MEMORY_CHOICES,key) && MEMORY_CHOICES[key].includes(value),
      '設定値が範囲外です。',400);
  }
  return {...memorySettingsFor(current,advanced),...patch};
}

export function drawMemoryCard(distribution,random = Math.random) {
  let ticket = Math.floor(random()*100);
  for (const {value,weight} of MEMORY_CARDS) {
    ticket -= distribution === 'uniform' ? 10 : weight;
    if (ticket < 0) return value;
  }
}

export function startMemoryBattle(ids,settings,now,common,random = Math.random,advanced = false) {
  settings = memorySettingsFor(settings,advanced);
  return {
    id:crypto.randomUUID(), ids, settings, timing:turnGrace(common), version:0,
    actorIndex:0, turn:0, phase:'deal', startsAt:now, endsAt:null,
    board:Array.from({length:settings.size**2},()=>drawMemoryCard(settings.distribution,random)),
    hp:Object.fromEntries(ids.map(id=>[id,settings.hp])), places:{}, winner:null,
    open:[], effect:{kind:'deal',at:now,until:now+settings.dealMs},
    ...(advanced ? {special:memoryEffects()} : {}),
  };
}

const actor = round => round.ids[round.actorIndex];
const canTakeTurn = (round,id,departed) => !departed.has(id) && (round.hp[id] > 0 || round.settings.traps);

function beginMemoryTurn(round,now,departed,keepActor = false,from = now) {
  const previous = actor(round);
  const newHand = !keepActor || !canTakeTurn(round,previous,departed);
  if (newHand) {
    const count = round.ids.length;
    for (let step=1;step<=count;step++) {
      const index = (round.actorIndex+step)%count;
      if (!canTakeTurn(round,round.ids[index],departed)) continue;
      round.actorIndex = index;
      break;
    }
  }
  round.open = [];
  round.effect = null;
  if (round.special) startMemoryChallenge(round.special,previous,actor(round),newHand || round.special.hand === 0);
  const missedWindow = round.settings.seconds !== null &&
    now >= from + round.timing.readyMs + round.settings.seconds*1000;
  beginTimedTurn(round,missedWindow ? now : from);
  advanceTimedSelection(round,now,()=>false);
}

function damagePlayers(round,targets,damage) {
  const eliminated = [], blocked = [];
  for (const id of targets) {
    if (round.special && blockMemoryDamage(round.special,id,damage)) {
      blocked.push(id);
      continue;
    }
    round.hp[id] = Math.max(0,round.hp[id]-damage);
    if (round.hp[id] === 0) eliminated.push(id);
  }
  const survivors = round.ids.filter(id=>round.hp[id]>0);
  for (const id of eliminated) {
    if (round.special) clearMemoryPowers(round.special,id);
    Object.defineProperty(round.places,id,{value:survivors.length+1,enumerable:true});
  }
  if (survivors.length === 1) round.winner = survivors[0];
  return {damage,eliminated,targets,...(blocked.length ? {blocked} : {})};
}

function showEffect(round,kind,now,details = {}) {
  round.phase = 'reveal';
  round.effect = {kind,at:now,until:now+round.settings.revealMs,...details};
  round.version++;
}

function finishMemoryResult(round) {
  round.phase = 'result';
  round.open = [];
  round.effect = null;
  if (round.special) {
    round.special = memoryEffects();
  }
  round.version++;
}

function captureMemoryResult(round,highlight,specialWin = false) {
  round.finalBoard ??= {
    winner:round.winner,specialWin,size:round.settings.size,
    board:[...round.board],highlight:[...highlight],
    players:roundRoster(round).map(player=>({...player,hp:round.hp[player.id]})),
  };
}

function refillMemoryCards(round,indices,random) {
  for (const index of indices) round.board[index] = drawMemoryCard(round.settings.distribution,random);
}

export function submitMemoryCard(round,id,{turn,step,index},now,departed,random = Math.random) {
  requireGame(round.ids.includes(id),'観戦中はカードを操作できません。',403,'forbidden');
  const selection = round.special?.selection;
  const expectedStep = selection ? Number(selection.first !== null) : round.open.length;
  requireGame(round.winner === null && id === actor(round) && !departed.has(id) && acceptsTimedMove(round,turn,now) && step === expectedStep,
    'この手番のカード受付は終了しました。',409,'memoryClosed');
  requireGame(Number.isInteger(index) && index >= 0 && index < round.board.length &&
    !round.open.includes(index) && index !== selection?.first,'盤面のカードを選んでください。',400);

  if (selection) {
    const result = chooseMemoryBonus(round,index);
    if (!result) {
      round.version++;
      return;
    }
    if (result.specialWin) {
      round.winner = id;
      captureMemoryResult(round,[...round.special.pair,index],true);
    }
    showEffect(round,'bonus',now,result);
    return;
  }

  if (round.hp[id] === 0) {
    requireGame(round.settings.traps,'この手番では操作できません。',403,'forbidden');
    placeMemoryTrap(round.board,index);
    beginMemoryTurn(round,now,departed);
    return;
  }

  const value = round.board[index];
  const matching = round.open.find(openIndex=>round.board[openIndex] === value);
  round.open.push(index);
  if (value === MEMORY_TRAP) {
    if (round.special) round.special.extraActive = false;
    const damage = damagePlayers(round,[id],round.settings.trapDamage);
    if (round.winner !== null) captureMemoryResult(round,[index]);
    showEffect(round,'trap',now,damage);
  } else if (matching !== undefined) {
    const targets = round.ids.filter(other=>other !== id && round.hp[other] > 0);
    const attack = damagePlayers(round,targets,value);
    if (round.winner !== null) captureMemoryResult(round,[matching,index]);
    if (round.special) {
      round.special.extraActive = false;
      if (round.winner !== null) {
        refillMemoryCards(round,[matching,index],random);
        finishMemoryResult(round);
        return;
      }
      round.special.pair = [matching,index];
    }
    showEffect(round,'pair',now,attack);
  } else if (round.open.length === 1 || (round.special?.extraActive && round.open.length === 2)) {
    round.version++;
  } else {
    if (round.special) round.special.extraActive = false;
    showEffect(round,'miss',now);
  }
}

function returnMemoryCards(round,kind,from,now,departed) {
  round.open = [];
  round.phase = 'return';
  round.effect = {kind,at:from,until:from+round.settings.flipMs,chain:kind === 'pair' && round.settings.chain};
  if (now >= round.effect.until) beginMemoryTurn(round,now,departed,round.effect.chain,round.effect.until);
  else round.version++;
}

function finishMemoryBonus(round,from,now,departed,random,effect) {
  const {special} = round;
  refillMemoryCards(round,effect?.replaced ?? [],random);
  refillMemoryCards(round,special.pair,random);
  if (effect?.value === 90) shuffleMemoryBoard(round.board,random);
  if (effect?.specialWin) {
    round.specialWin = true;
    finishMemoryResult(round);
    return;
  }
  special.selection = null;
  special.peek = null;
  special.pair = [];
  returnMemoryCards(round,'pair',from,now,departed);
}

export function advanceMemoryBattle(round,now,departed,random = Math.random) {
  if (round.phase === 'result') return;
  if (round.phase === 'deal' || round.phase === 'return') {
    if (now < round.effect.until) return;
    beginMemoryTurn(round,now,departed,round.phase === 'deal' || round.effect.chain,round.effect.until);
    return;
  }
  if (round.phase === 'reveal') {
    const {kind,until,damage} = round.effect;
    // A room may already be displaying the decisive flip when the worker is updated.
    if (round.winner !== null && !round.finalBoard) {
      const flip = round.open.at(-1);
      const highlight = kind === 'trap' ? [flip] :
      kind === 'bonus' ? [...round.special.pair,flip] : round.open;
      captureMemoryResult(round,highlight,Boolean(round.effect.specialWin));
      round.version++;
    }
    if (now < until) return;
    if (round.special && kind === 'pair') {
      if (departed.has(actor(round))) {
        finishMemoryBonus(round,until,now,departed,random);
      } else {
        const bonus = beginMemoryBonus(round,actor(round),damage);
        if (bonus) showEffect(round,'bonus',now,bonus);
        else {
          beginTimedTurn(round,now);
          advanceTimedSelection(round,now,()=>false);
        }
      }
      return;
    }
    if (kind === 'bonus') {
      finishMemoryBonus(round,until,now,departed,random,round.effect);
      return;
    }
    const replaced = kind === 'pair' ? round.open :
      kind === 'trap' ? [round.open.at(-1)] : [];
    refillMemoryCards(round,replaced,random);
    if (round.winner !== null) finishMemoryResult(round);
    else returnMemoryCards(round,kind,until,now,departed);
    return;
  }

  const current = actor(round);
  const exited = departed.has(current);
  const selection = round.special?.selection;
  if (exited && !selection && !round.ids.some(id=>canTakeTurn(round,id,departed))) return;
  if (!exited && !advanceTimedSelection(round,now,()=>false)) return;
  if (selection) {
    if (selection.value === 100 && !exited) {
      round.special.selection = null;
      showEffect(round,'bonus',now,{value:100,specialWin:false});
    } else finishMemoryBonus(round,now,now,departed,random);
    return;
  }
  if (round.special) round.special.extraActive = false;
  if (round.open.length) returnMemoryCards(round,'timeout',now,now,departed);
  else beginMemoryTurn(round,now,departed);
}

export function memoryRanking(round) {
  return round.ids.map(id=>({
    id,hp:round.hp[id],rank:id === round.winner ? 1 : (round.specialWin && round.hp[id] > 0 ? 2 :
      Object.hasOwn(round.places,id) ? round.places[id] : null),
  })).sort((a,b)=>(a.rank ?? Infinity)-(b.rank ?? Infinity));
}

export function memoryView(round,viewer) {
  const {id,version,phase,turn,startsAt,endsAt,settings,open,effect,winner,hp} = round;
  const board = round.board.map((value,index)=>open.includes(index) ? value : null);
  return {id,version,phase,turn,startsAt,endsAt,settings,board,effect,winner,hp,
    actor:phase === 'result' ? null : actor(round),
    step:round.special?.selection ?
      Number(viewer === actor(round) && round.special.selection.first !== null) : open.length,
    ...(round.special && !round.finalBoard ? memoryBonusView(round,viewer,actor(round)) : {}),
    ...(round.finalBoard ? {finalBoard:round.finalBoard,bonus:null} : {}),
    ...(round.specialWin ? {specialWin:true} : {}),
    ...(phase === 'result' ? {ranking:memoryRanking(round)} : {}),
  };
}

export function memoryHistorySnapshot(round,roster) {
  const {winner,specialWin,settings,finalBoard} = round;
  return {
    overview:{winner,...(specialWin ? {specialWin:true} : {})},
    details:{roster,settings,ranking:memoryRanking(round),...(finalBoard ? {finalBoard} : {})},
  };
}
