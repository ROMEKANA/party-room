import {isOnline,requireGame} from '../../room.js';
import {acceptsTimedMove,advanceTimedSelection,beginTimedTurn,recordTimedMove,turnGrace} from '../../timed-turn.js';
import {DEFAULT_FLIP_MS,roundText,UNANIMOUS_MIN} from '../../../shared/games/unanimous-game/settings.js';
import {TOPICS_BY_MODE} from './topics.js';

const choose = items=>items[Math.floor(Math.random() * items.length)];
const drawTopic = (mode,previous)=>choose(TOPICS_BY_MODE[mode].filter(topic=>topic !== previous));
const answering = phase=>['prepare','select','closing'].includes(phase);
const submitted = (round,id)=>Object.hasOwn(round.moves,id);
const isParticipant = (r,id)=>r.ids.includes(id) && !r.departed.includes(id);
// A round already in judgment when upgrading keeps its previously visible cards.
const revealedIds = r=>r.revealed ?? r.ids;
function judgeFor(s) {
  const r = s.round;
  return r.departed.includes(r.setter) && isParticipant(r,s.host) ? s.host : r.topicSetter;
}

const following = (ids,id)=>{
  const index = ids.indexOf(id);
  return ids.slice(index + 1).concat(ids.slice(0,index));
};

export function startRound(s,ids,settings,players) {
  const session = s.unanimousSession ??= {successes:0,total:0,streak:0};
  delete session.interrupted;
  const previous = session.previous;
  const order = previous && (previous.left || !ids.includes(previous.setter) ? previous.ids : ids);
  const setter = settings.setter ?? (order ? following(order,previous.setter).find(id=>ids.includes(id)) ?? ids[0] : choose(ids));
  session.previous = {setter,ids};
  for (const player of players) player.unanimousRecovery = player.token;
  return {
    id:crypto.randomUUID(),version:0,turn:0,phase:'topic',ids,departed:[],
    setter,topicSetter:setter,settings:{...settings},candidate:drawTopic(settings.mode),timing:turnGrace(s.common),
  };
}

export function advanceRound(s,now) {
  const r = s.round;
  if (r.phase === 'result') return;
  if (r.ids.length - r.departed.length < UNANIMOUS_MIN) {
    s.unanimousSession.interrupted = true;
    s.round = null;
    s.scope = crypto.randomUUID();
    s.players = s.players.filter(p=>!p.left);
    return;
  }
  if (r.departed.includes(r.topicSetter)) {
    const eligible = new Set(s.players.filter(p=>p.participation === 'player' && isOnline(p,now)).map(p=>p.id));
    const replacement = following(r.ids,r.topicSetter).find(id=>eligible.has(id) && !r.departed.includes(id));
    if (replacement) {
      r.topicSetter = replacement;
      r.version++;
    }
  }
  if (!answering(r.phase)) return;
  const allReady = ()=>r.ids.every(id=>submitted(r,id) || r.departed.includes(id));
  if (advanceTimedSelection(r,now,allReady,true)) {
    r.revealed = [];
    r.phase = 'judge';
    r.version++;
  }
}

export function actRound(s,id,action,now) {
  const r = s.round;
  requireGame(r && r.id === action.round,'対戦が切り替わりました。',409,'stale');
  requireGame(isParticipant(r,id),'対戦中のプレイヤーのみ操作できます。',403,'forbidden');
  if (action.type === 'unanimousAnswer') {
    requireGame(answering(r.phase) && acceptsTimedMove(r,action.turn,now) && !submitted(r,id),
      'この回答は確定済みか、受付が終了しました。',409,'unanimousClosed');
    requireGame(action.automatic !== true || r.phase === 'closing',
      '時間切れ後に自動確定できます。',409,'unanimousClosed');
    const text = roundText(action.text,{multiline:true});
    requireGame(text,'回答を1〜60文字で入力してください。',400);
    recordTimedMove(r,id,1,()=>({text}));
    return;
  }
  const judging = action.type === 'unanimousReveal' || action.type === 'unanimousJudge';
  requireGame(id === (judging ? judgeFor(s) : r.topicSetter),
    'この操作はお題決定者か代行者のみ行えます。',403,'forbidden');
  if (action.type === 'unanimousReveal') {
    requireGame(r.phase === 'judge','公開できるのは回答受付の終了後です。',409,'stale');
    requireGame(action.player === null || r.ids.includes(action.player),'公開するカードが無効です。',400);
    // Reveals in the same round commute, even when received with the same version.
    const open = revealedIds(r);
    const next = r.ids.filter(player=>open.includes(player) || action.player === null || action.player === player);
    if (next.length !== open.length) {
      r.revealed = next;
      r.version++;
    }
    return;
  }
  requireGame(action.version === r.version,'ゲームが進みました。最新の画面で操作してください。',409,'stale');
  if (action.type === 'unanimousJudge') {
    requireGame(r.phase === 'judge' && r.ids.every(player=>revealedIds(r).includes(player)),
      'すべての回答を公開してから判定してください。',409,'stale');
    requireGame(typeof action.success === 'boolean','成功か失敗を選んでください。',400);
    r.outcome = {success:action.success};
    r.judgedBy = id;
    r.phase = 'result';
    r.version++;
    return;
  }
  requireGame(r.phase === 'topic','お題は確定済みです。',409,'stale');
  if (action.type === 'unanimousReroll') {
    r.candidate = drawTopic(r.settings.mode,r.candidate);
    r.version++;
    return;
  }
  requireGame(['random','custom'].includes(action.source),'お題の選び方が無効です。',400);
  const topic = action.source === 'random' ? r.candidate : roundText(action.text);
  requireGame(topic,'お題を1〜60文字で入力してください。',400);
  r.topic = topic;
  delete r.candidate;
  beginTimedTurn(r,now);
}

function answers(r) {
  return r.ids.map(id=>({id,text:submitted(r,id) ? r.moves[id].text : null}));
}

export function roundView(s,id) {
  const r = s.round;
  const participant = isParticipant(r,id);
  const view = {id:r.id,version:r.version,phase:r.phase,participant,
    mode:r.settings.mode,topicSetter:r.topicSetter,originalSetter:r.setter};
  if (r.phase === 'topic') {
    if (participant && id === r.topicSetter) view.candidate = r.candidate;
    return view;
  }
  const done = r.ids.filter(player=>submitted(r,player));
  if (answering(r.phase)) {
    const {turn,startsAt,endsAt} = r;
    // Only unfinished participants and observers need the public topic while waiting.
    if (!done.includes(id) || !participant) view.topic = r.topic;
    return {...view,turn,startsAt,endsAt,done,total:r.ids.length};
  }
  const judge = r.judgedBy ?? (r.phase === 'judge' ? judgeFor(s) : r.topicSetter);
  return {...view,topic:r.topic,done,answers:answers(r),judge,revealed:revealedIds(r),
    flipMs:r.settings.flipMs ?? DEFAULT_FLIP_MS,...(r.outcome && {outcome:r.outcome})};
}

export function historySnapshot(r,roster) {
  return {
    overview:{topic:r.topic,mode:r.settings.mode,success:r.outcome.success},
    details:{roster,answers:answers(r),settings:{...r.settings,...r.timing},originalSetter:r.setter,judge:r.judgedBy ?? r.topicSetter},
  };
}

export function canReadHistory(record) {
  return Array.isArray(record.roster) && Array.isArray(record.answers) && record.settings &&
    ['match','distinct'].includes(record.mode) && typeof record.success === 'boolean' && typeof record.topic === 'string' &&
    record.roster.length === record.answers.length && record.answers.every((answer,index)=>
      answer && typeof answer.id === 'string' && answer.id === record.roster[index]?.id &&
      (answer.text === null || typeof answer.text === 'string'));
}
