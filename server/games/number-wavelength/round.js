import {cardText,checkedTopic} from '../../../shared/games/number-wavelength/settings.js';
import {shuffle} from '../../core/shuffle.js';
import {requireGame} from '../../room.js';
import {acceptsTimedMove,advanceTimedSelection,beginTimedTurn,recordTimedMove,turnGrace} from '../../timed-turn.js';
import {TOPICS} from './topics.js';

const numbers = Array.from({length:100},(_,i)=>i + 1);
const choose = values=>values[Math.floor(Math.random() * values.length)];
const drawTopic = previous=>choose(TOPICS.filter(value=>value.topic !== previous?.topic));
const participant = (r,id)=>r.ids.includes(id) && !r.departed.includes(id);
const hasAnswered = (r,id)=>Object.hasOwn(r.clock?.moves ?? {},id);

function nextSetter(order,current,eligible) {
  const index = order.indexOf(current);
  return order.slice(index + 1).concat(order.slice(0,index + 1)).find(id=>eligible.includes(id));
}

export function startRound(s,ids,now,settings) {
  const session = s.wavelengthSession ??= {clears:0,total:0};
  const r = {
    id:crypto.randomUUID(),version:0,phase:'topic',ids,settings,timing:turnGrace(s.common),
    initialLives:settings.lives,lives:settings.lives,departed:[],cards:[],revealed:[],events:[],
    revealEpoch:0,firstRevealTurn:0,
  };
  if (settings.mode === 'telepathy') {
    deal(r);
    beginReveal(r,now);
  } else {
    const previous = session.previous;
    const order = previous && (ids.includes(previous.setter) ? ids : previous.ids);
    r.setter = settings.setter ?? (order && nextSetter(order,previous.setter,ids)) ?? choose(ids);
    r.candidate = drawTopic();
    session.previous = {setter:r.setter,ids};
  }
  return r;
}

function deal(r) {
  const drawn = shuffle(numbers);
  r.cards = r.ids.flatMap((owner,index)=>Array.from({length:r.settings.cardsPerPlayer},(_,dealOrder)=>({
    id:crypto.randomUUID(),owner,dealOrder,number:drawn[index * r.settings.cardsPerPlayer + dealOrder],
    answer:null,status:r.departed.includes(owner) ? 'departed' : 'held',mistake:false,
  })));
}

function resetClock(r,now,seconds) {
  r.clock = {turn:r.clock?.turn ?? 0,version:0,timing:r.timing,settings:{seconds}};
  beginTimedTurn(r.clock,now);
  r.version++;
}

function beginReveal(r,now) {
  r.phase = 'reveal';
  resetClock(r,now,r.settings.revealSeconds);
  r.firstRevealTurn = r.clock.turn;
}

function loseLives(r,kind,amount,cards = []) {
  if (!amount) return;
  r.events.push({kind,amount,cards:cards.map(card=>card.id)});
  const left = r.lives - amount;
  r.lives = r.settings.lifeMode === 'challenge' ? Math.max(0,left) : left;
}

function finish(r) {
  r.phase = 'result';
  r.success = r.lives > 0 && r.revealed.length > 0 && !r.cards.some(card=>card.status === 'held');
  delete r.candidate;
  delete r.clock;
  r.version++;
}

function finishIfNeeded(r) {
  if ((r.settings.lifeMode === 'challenge' && r.lives === 0) || !r.cards.some(card=>card.status === 'held')) {
    finish(r);
    return true;
  }
  return false;
}

export function onLeave(s,id) {
  const r = s.round;
  if (!participant(r,id)) return;
  r.departed.push(id);
  if (r.phase === 'topic') {
    loseLives(r,'departed',r.settings.cardsPerPlayer);
  } else {
    const removed = r.cards.filter(card=>card.owner === id && card.status === 'held');
    for (const card of removed) card.status = 'departed';
    loseLives(r,'departed',removed.length,removed);
  }
  r.version++;
}

function finalizeAnswers(r,now) {
  const missing = r.cards.filter(card=>card.status === 'held' && card.answer === null);
  for (const card of missing) card.status = 'unanswered';
  loseLives(r,'unanswered',missing.length,missing);
  if (!finishIfNeeded(r)) beginReveal(r,now);
}

export function advanceRound(s,now) {
  const r = s.round;
  if (r.phase === 'result') return;
  if (r.phase === 'topic') {
    const eligible = r.ids.filter(id=>!r.departed.includes(id));
    if (!eligible.length || (r.settings.lifeMode === 'challenge' && r.lives === 0)) {
      deal(r);
      finish(r);
    } else if (r.departed.includes(r.setter)) {
      r.setter = nextSetter(r.ids,r.setter,eligible);
      s.wavelengthSession.previous = {setter:r.setter,ids:r.ids};
      r.version++;
    }
    return;
  }
  if (r.phase === 'answer' && r.ids.every(id=>hasAnswered(r,id) || r.departed.includes(id))) {
    finalizeAnswers(r,now);
    return;
  }
  if (finishIfNeeded(r)) return;
  const version = r.clock.version;
  const closed = advanceTimedSelection(r.clock,now,()=>false);
  if (r.clock.version !== version) r.version++;
  if (!closed) return;
  if (r.phase === 'answer') {
    finalizeAnswers(r,now);
  } else {
    loseLives(r,'timeout',1);
    if (!finishIfNeeded(r)) {
      r.revealEpoch++;
      beginReveal(r,now);
    }
  }
}

function chooseTopic(r,id,a,now) {
  requireGame(r.phase === 'topic' && a.version === r.version,'お題の画面が変わりました。',409,'stale');
  requireGame(id === r.setter,'お題を決められるのはお題決定者のみです。',403,'forbidden');
  if (a.type === 'wavelengthReroll') {
    r.candidate = drawTopic(r.candidate);
    r.version++;
    return;
  }
  requireGame(a.source === 'random' || a.source === 'custom','お題の選び方が無効です。',400);
  const topic = a.source === 'random' ? r.candidate : checkedTopic(a.topic);
  requireGame(topic,'お題は60文字、両端の基準は各20文字以内で入力してください。',400);
  r.topic = topic;
  delete r.candidate;
  deal(r);
  r.phase = 'answer';
  const {answerSeconds,cardsPerPlayer} = r.settings;
  resetClock(r,now,answerSeconds === null ? null : answerSeconds * cardsPerPlayer);
}

function submitAnswers(r,id,a,now) {
  requireGame(r.phase === 'answer' && !hasAnswered(r,id) && acceptsTimedMove(r.clock,a.turn,now),
    '回答は確定済みか、受付が終了しました。',409,'wavelengthClosed');
  requireGame(a.automatic !== true || r.clock.phase === 'closing','自動確定は時間切れ後に行います。',409,'wavelengthEarly');
  const cards = r.cards.filter(card=>card.owner === id);
  const input = a.answers;
  requireGame(input && typeof input === 'object' && !Array.isArray(input) &&
    Object.keys(input).every(key=>cards.some(card=>card.id === key)),'対象のカードが見つかりません。',400);
  const answers = cards.map(card=>cardText(input[card.id]));
  requireGame(a.automatic === true || answers.every(Boolean),'すべての回答を20文字以内で入力してください。',400);
  for (const [index,card] of cards.entries()) card.answer = answers[index];
  recordTimedMove(r.clock,id,1,()=>({}));
  r.version++;
}

function reveal(r,id,a,now) {
  requireGame(r.phase === 'reveal','公開の受付が終了しました。',409,'wavelengthClosed');
  const card = r.cards.find(value=>value.id === a.card);
  requireGame(card?.owner === id,'自分のカードを選んでください。',403,'forbidden');
  requireGame(card.status === 'held','このカードは公開できません。',409,'wavelengthClosed');
  const clock = r.clock;
  // Conditional room writes retry against the accepted predecessor. A reveal from
  // the same timeout interval remains valid after another player's reveal.
  const previousWindow = Number.isSafeInteger(a.turn) && a.turn >= r.firstRevealTurn && a.turn < clock.turn;
  const accepting = acceptsTimedMove(clock,clock.turn,now);
  requireGame(a.epoch === r.revealEpoch &&
    (a.turn === clock.turn && accepting || previousWindow && (accepting || now < clock.startsAt)),
  '公開の受付が切り替わりました。',409,'wavelengthClosed');
  const last = r.cards.find(value=>value.id === r.revealed.at(-1));
  card.mistake = Boolean(last && card.number < last.number);
  card.status = 'revealed';
  r.revealed.push(card.id);
  if (card.mistake) loseLives(r,'mistake',1,[card]);
  if (!finishIfNeeded(r)) resetClock(r,now,r.settings.revealSeconds);
}

export function actRound(s,id,action,now) {
  const r = s.round;
  requireGame(r && r.id === action.round,'対戦が切り替わりました。',409,'stale');
  requireGame(participant(r,id),'対戦中のプレイヤーのみ操作できます。',403,'forbidden');
  if (action.type === 'wavelengthReveal') return reveal(r,id,action,now);
  if (action.type === 'wavelengthAnswer') return submitAnswers(r,id,action,now);
  return chooseTopic(r,id,action,now);
}

function publicClock(clock) {
  const {phase,turn,startsAt,endsAt,closesAt} = clock;
  return {phase,turn,startsAt,endsAt,closesAt};
}

export function roundView(r,id) {
  const own = participant(r,id);
  const {mode} = r.settings;
  const {phase,lives,initialLives,setter,topic} = r;
  const view = {id:r.id,version:r.version,phase,mode,lives,initialLives,setter,participant:own,
    total:r.ids.length * r.settings.cardsPerPlayer};
  if (phase === 'topic') {
    return own && id === setter ? {...view,candidate:r.candidate} : view;
  }
  if (phase === 'answer') {
    const done = r.ids.filter(owner=>hasAnswered(r,owner));
    const cards = own && !done.includes(id) ? r.cards.filter(card=>card.owner === id).map(({id,number})=>({id,number})) : [];
    return {...view,topic,done,cards,clock:publicClock(r.clock)};
  }
  if (phase === 'result') {
    return {...view,topic,cards:r.cards,revealed:r.revealed,success:r.success,events:r.events};
  }
  const cards = r.cards.map(({number,answer,...card})=>({
    ...card,answer:card.status === 'departed' ? null : answer,
    ...(card.status === 'revealed' || own && card.owner === id ? {number} : {}),
  }));
  return {...view,topic,cards,revealed:r.revealed,clock:publicClock(r.clock),epoch:r.revealEpoch,
    timeouts:r.revealEpoch};
}

export function historySnapshot(r,roster) {
  return {
    overview:{topic:r.topic,mode:r.settings.mode,success:r.success},
    details:{roster,settings:r.settings,timing:r.timing,setter:r.setter,cards:r.cards,revealed:r.revealed,
      lives:r.lives,initialLives:r.initialLives,events:r.events},
  };
}

export function canReadHistory(record) {
  const {roster,cards,revealed,events,settings,mode,success,lives,initialLives,topic} = record;
  if (!Array.isArray(roster) || !Array.isArray(cards) || !Array.isArray(revealed) || !Array.isArray(events) ||
      !settings || !['topic','telepathy'].includes(mode) || typeof success !== 'boolean' ||
      !Number.isInteger(lives) || !Number.isInteger(initialLives) || (topic !== undefined && !checkedTopic(topic))) return false;
  return roster.every(player=>player && typeof player.id === 'string') &&
    cards.every(card=>card && typeof card.id === 'string' && roster.some(player=>player.id === card.owner) &&
      Number.isInteger(card.number) && ['held','unanswered','departed','revealed'].includes(card.status) &&
      (card.answer === null || typeof card.answer === 'string')) &&
    revealed.every(id=>cards.some(card=>card.id === id && card.status === 'revealed')) &&
    events.every(event=>event && typeof event.kind === 'string' && Number.isInteger(event.amount));
}
