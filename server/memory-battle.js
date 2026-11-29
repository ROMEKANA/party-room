import {MEMORY_CARDS,MEMORY_CHOICES,MEMORY_DEFAULTS,MEMORY_TRAP} from '../web/memory-battle-rules.js';
import {requireGame} from './room.js';
import {acceptsTimedMove,advanceTimedSelection,beginTimedTurn,turnGrace} from './timed-turn.js';

export function updateMemorySettings(current,patch) {
  requireGame(patch && typeof patch === 'object' && !Array.isArray(patch),'設定が無効です。',400);
  for (const [key,value] of Object.entries(patch)) {
    requireGame(Object.hasOwn(MEMORY_CHOICES,key) && MEMORY_CHOICES[key].includes(value),
      '設定値が範囲外です。',400);
  }
  return {...MEMORY_DEFAULTS,...current,...patch};
}

export function drawMemoryCard(distribution,random = Math.random) {
  let ticket = Math.floor(random()*100);
  for (const {value,weight} of MEMORY_CARDS) {
    ticket -= distribution === 'uniform' ? 10 : weight;
    if (ticket < 0) return value;
  }
}

export function startMemoryBattle(ids,settings,now,common,random = Math.random) {
  settings = {...MEMORY_DEFAULTS,...settings};
  return {
    id:crypto.randomUUID(), ids, settings, timing:turnGrace(common), version:0,
    actorIndex:0, turn:0, phase:'deal', startsAt:now, endsAt:null,
    board:Array.from({length:settings.size**2},()=>drawMemoryCard(settings.distribution,random)),
    hp:Object.fromEntries(ids.map(id=>[id,settings.hp])), places:{}, winner:null,
    open:[], effect:{kind:'deal',at:now,until:now+settings.dealMs},
  };
}

const actor = round => round.ids[round.actorIndex];
const canTakeTurn = (round,id,departed) => !departed.has(id) && (round.hp[id] > 0 || round.settings.traps);

function beginMemoryTurn(round,now,departed,keepActor = false,from = now) {
  if (!keepActor || !canTakeTurn(round,actor(round),departed)) {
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
  const missedWindow = round.settings.seconds !== null &&
    now >= from + round.timing.readyMs + round.settings.seconds*1000;
  beginTimedTurn(round,missedWindow ? now : from);
  advanceTimedSelection(round,now,()=>false);
}

function damagePlayers(round,targets,damage) {
  const eliminated = [];
  for (const id of targets) {
    round.hp[id] = Math.max(0,round.hp[id]-damage);
    if (round.hp[id] === 0) eliminated.push(id);
  }
  const survivors = round.ids.filter(id=>round.hp[id]>0);
  for (const id of eliminated) {
    Object.defineProperty(round.places,id,{value:survivors.length+1,enumerable:true});
  }
  if (survivors.length === 1) round.winner = survivors[0];
  return eliminated;
}

function showEffect(round,kind,now,details = {}) {
  round.phase = 'reveal';
  round.effect = {kind,at:now,until:now+round.settings.revealMs,...details};
  round.version++;
}

export function submitMemoryCard(round,id,{turn,step,index},now,departed) {
  requireGame(round.ids.includes(id),'観戦中はカードを操作できません。',403,'forbidden');
  requireGame(id === actor(round) && acceptsTimedMove(round,turn,now) && step === round.open.length,
    'この手番のカード受付は終了しました。',409,'memoryClosed');
  requireGame(Number.isInteger(index) && index >= 0 && index < round.board.length && !round.open.includes(index),
    '盤面のカードを選んでください。',400);

  if (round.hp[id] === 0) {
    requireGame(round.settings.traps,'この手番では操作できません。',403,'forbidden');
    round.board[index] = MEMORY_TRAP;
    beginMemoryTurn(round,now,departed);
    return;
  }

  const value = round.board[index];
  round.open.push(index);
  if (value === MEMORY_TRAP) {
    const damage = round.settings.trapDamage;
    const eliminated = damagePlayers(round,[id],damage);
    showEffect(round,'trap',now,{damage,eliminated,targets:[id]});
  } else if (round.open.length === 1) {
    round.version++;
  } else if (round.board[round.open[0]] === value) {
    const targets = round.ids.filter(other=>other !== id && round.hp[other] > 0);
    const eliminated = damagePlayers(round,targets,value);
    showEffect(round,'pair',now,{damage:value,eliminated,targets});
  } else {
    showEffect(round,'miss',now);
  }
}

export function advanceMemoryBattle(round,now,departed,random = Math.random) {
  if (round.phase === 'result') return;
  if (round.phase === 'deal' || round.phase === 'return') {
    if (now < round.effect.until) return;
    beginMemoryTurn(round,now,departed,round.phase === 'deal' || round.effect.chain,round.effect.until);
    return;
  }
  if (round.phase === 'reveal') {
    const {kind,until} = round.effect;
    if (now < until) return;
    const indices = round.open;
    const replaced = kind === 'pair' ? indices :
      kind === 'trap' ? [indices.at(-1)] : [];
    for (const index of replaced) round.board[index] = drawMemoryCard(round.settings.distribution,random);
    round.open = [];
    if (round.winner !== null) {
      round.phase = 'result';
      round.effect = null;
    } else {
      round.phase = 'return';
      round.effect = {kind,at:until,until:until+round.settings.flipMs,
        chain:kind === 'pair' && round.settings.chain};
      if (now >= round.effect.until) {
        beginMemoryTurn(round,now,departed,round.effect.chain,round.effect.until);
        return;
      }
    }
    round.version++;
    return;
  }

  const current = actor(round);
  if (departed.has(current) && !round.ids.some(id=>canTakeTurn(round,id,departed))) return;
  if (!departed.has(current) && !advanceTimedSelection(round,now,()=>false)) return;
  if (round.open.length) {
    round.phase = 'return';
    round.effect = {kind:'timeout',at:now,until:now+round.settings.flipMs};
    round.open = [];
    round.version++;
  } else {
    beginMemoryTurn(round,now,departed);
  }
}

export function memoryRanking(round) {
  return round.ids.map(id=>({
    id,hp:round.hp[id],rank:id === round.winner ? 1 : (Object.hasOwn(round.places,id) ? round.places[id] : null),
  })).sort((a,b)=>(a.rank ?? Infinity)-(b.rank ?? Infinity));
}

export function memoryView(round) {
  const {id,version,phase,turn,startsAt,endsAt,settings,open,effect,winner,hp} = round;
  const board = round.board.map((value,index)=>open.includes(index) ? value : null);
  return {id,version,phase,turn,startsAt,endsAt,settings,board,effect,winner,hp,
    actor:phase === 'result' ? null : actor(round),
    step:open.length,
    ...(phase === 'result' ? {ranking:memoryRanking(round)} : {}),
  };
}
