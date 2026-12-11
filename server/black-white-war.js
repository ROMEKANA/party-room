import {WAR_CARDS,WAR_CHOICES,warColor} from '../web/black-white-war-rules.js';
import {requireGame} from './room.js';
import {settingChoice} from './settings.js';
import {acceptsTimedMove,advanceTimedSelection,beginTimedTurn,recordTimedMove,turnGrace} from './timed-turn.js';

export function updateWarSettings(current,patch) {
  requireGame(patch && typeof patch === 'object' && !Array.isArray(patch),'設定が無効です。',400);
  for (const [key,value] of Object.entries(patch)) {
    requireGame(settingChoice(WAR_CHOICES,key,value),'設定値が範囲外です。',400);
  }
  return {...current,...patch};
}

export function compareWarCards(left,right) {
  if (left === 1 && right === 8) return 1;
  if (left === 8 && right === 1) return -1;
  return Math.sign(left-right);
}

const specialWin = (winner,loser) => winner === 1 && loser === 8;

export function warOutcome(ids,wins,rounds) {
  const byWins = Math.sign(wins[0]-wins[1]);
  if (byWins) return {winner:ids[byWins < 0 ? 1 : 0],draw:false,reason:'wins'};
  const special = ids.map((_,index)=>rounds.some(({cards})=>specialWin(cards[index],cards[1-index])));
  if (special[0] !== special[1]) return {winner:ids[special[0] ? 0 : 1],draw:false,reason:'one-beats-eight'};
  return {winner:null,draw:true,reason:'draw'};
}

function beginWarRound(round,now) {
  round.number = round.rounds.length + 1;
  round.stage = round.settings.mode === 'alternate' ? 'first' : 'both';
  round.cards = [null,null];
  round.judgment = null;
  round.phaseUntil = null;
  beginTimedTurn(round,now);
}

export function startWar(ids,settings,now,timing,random = Math.random) {
  const round = {
    id:crypto.randomUUID(),ids,version:0,turn:0,settings:{...settings},timing:turnGrace(timing),
    firstIndex:Math.floor(random()*ids.length),
    unused:ids.map(()=>[...WAR_CARDS]),wins:[0,0],draws:0,rounds:[],
  };
  beginWarRound(round,now);
  return round;
}

function takingTurns(round) {
  if (round.stage === 'both') return [0,1];
  return [round.stage === 'first' ? round.firstIndex : 1-round.firstIndex];
}

function warLegalCards(round,index) {
  const hand = round.unused[index];
  if (round.stage !== 'second' || !round.settings.oppositeOnly) return hand;
  const firstColor = warColor(round.cards[round.firstIndex]);
  return hand.filter(card=>warColor(card) !== firstColor);
}

export function submitWarCard(round,id,request,now) {
  const index = round.ids.indexOf(id);
  requireGame(index >= 0,'観戦中はカードを出せません。',403,'forbidden');
  requireGame(request.number === round.number && request.stage === round.stage &&
    acceptsTimedMove(round,request.turn,now) && takingTurns(round).includes(index),
    'この回の受付は終了しました。',409,'warClosed');
  requireGame(!Object.hasOwn(round.moves,id),'この札は確定済みです。',409,'warClosed');
  requireGame(warLegalCards(round,index).includes(request.card),'使用できる手札を選んでください。',400,'warInvalid');
  recordTimedMove(round,id,1,()=>({card:request.card}));
}

export function advanceWar(round,now,departed,random = Math.random) {
  if (round.phase === 'result') return;
  if (round.phase === 'judgment') {
    if (now < round.phaseUntil) return;
    if (round.number === WAR_CARDS.length) {
      round.outcome = warOutcome(round.ids,round.wins,round.rounds);
      round.phase = 'result';
      round.version++;
    } else {
      round.firstIndex = 1-round.firstIndex;
      beginWarRound(round,now);
    }
    return;
  }
  if (round.phase === 'reveal') {
    if (now < round.phaseUntil) return;
    const comparison = compareWarCards(...round.cards);
    const winner = comparison === 0 ? null : comparison > 0 ? 0 : 1;
    if (winner === null) round.draws++;
    else round.wins[winner]++;
    round.judgment = winner === null ? null : round.ids[winner];
    round.rounds.push({cards:round.cards,winner:round.judgment,
      special:winner !== null && specialWin(round.cards[winner],round.cards[1-winner])});
    round.phase = 'judgment';
    round.phaseUntil = now + round.settings.judgmentMs;
    round.version++;
    return;
  }
  const active = takingTurns(round);
  const choose = index => {
    const legal = warLegalCards(round,index);
    return legal[Math.floor(random()*legal.length)];
  };
  if (now >= round.startsAt) {
    for (const index of active) {
      const id = round.ids[index];
      if (departed?.has(id) && !Object.hasOwn(round.moves,id)) {
        recordTimedMove(round,id,1,()=>({card:choose(index)}));
      }
    }
  }
  if (!advanceTimedSelection(round,now,()=>active.every(index=>Object.hasOwn(round.moves,round.ids[index])),true)) return;
  for (const index of active) {
    const id = round.ids[index];
    const card = Object.hasOwn(round.moves,id) ? round.moves[id].card : choose(index);
    round.cards[index] = card;
    round.unused[index] = round.unused[index].filter(value=>value !== card);
  }
  if (round.stage === 'first') {
    round.stage = 'second';
    beginTimedTurn(round,now);
  } else {
    round.phase = 'reveal';
    round.phaseUntil = now + round.settings.revealMs;
    round.version++;
  }
}

const resultData = ({ids,settings,wins,draws,rounds,outcome})=>({ids,settings,wins,draws,rounds,outcome});

export function warView(round,id) {
  const {id:match,version,turn,number,phase,stage,settings,startsAt,endsAt,ids,cards,wins,draws} = round;
  if (phase === 'result') return {id:match,version,phase,...resultData(round)};
  const index = ids.indexOf(id);
  const choosing = ['prepare','select','closing'].includes(phase) ? takingTurns(round).map(i=>ids[i]) : [];
  const done = ids.filter((player,i)=>cards[i] !== null || Object.hasOwn(round.moves,player));
  return {id:match,version,turn,number,phase,stage,settings,startsAt,endsAt,ids,wins,draws,choosing,done,
    colors:cards.map(card=>card === null ? null : warColor(card)),
    remaining:round.unused.map(hand=>{
      const black = hand.filter(card=>warColor(card) === 'black').length;
      return {black,white:hand.length-black};
    }),
    ...(index >= 0 ? {
      unused:round.unused[index],legal:choosing.includes(id) ? warLegalCards(round,index) : [],
      own:cards[index] ?? (Object.hasOwn(round.moves,id) ? round.moves[id].card : null),
    } : {}),
    ...(phase === 'judgment' ? {judgment:round.judgment} : {}),
  };
}

export function warHistorySnapshot(round,roster) {
  return {overview:{winner:round.outcome.winner},details:{...resultData(round),roster}};
}

export function canReadWarHistory(record) {
  return Array.isArray(record.ids) && record.ids.length === 2 && record.ids.every(id=>typeof id === 'string') &&
    Array.isArray(record.wins) && record.wins.length === 2 && record.wins.every(Number.isInteger) &&
    Number.isInteger(record.draws) && record.outcome && record.settings && Array.isArray(record.roster) &&
    Array.isArray(record.rounds) && record.rounds.length === WAR_CARDS.length &&
    record.rounds.every(row=>Array.isArray(row?.cards) && row.cards.length === 2 && row.cards.every(card=>WAR_CARDS.includes(card)));
}
