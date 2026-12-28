import {validSetting} from '../../../shared/core/settings.js';
import {rightNeighbor} from '../../../web/games/tier/config.js';
import {HINT_FIELDS,HINT_MAX_LENGTH,HINT_MIN_PLAYERS,HINT_TOPIC_MAX_LENGTH,hintAnswerSeconds,hintSettingsFor,hintText} from '../../../shared/games/hint-game/hint-rules.js';
import {HINT_TOPICS} from './hint-topics.js';
import {isOnline,moveRolesFirst,requireGame} from '../../room.js';
import {acceptsTimedMove,advanceTimedSelection,beginTimedTurn,recordTimedMove,turnGrace} from '../../timed-turn.js';

export const HINT_OPERATIONS = ['hintReroll','hintTopic','hintSubmit','hintToggle','hintReview','hintAnswer','hintPass','hintJudge'];
export const writingHints = round => ['prepare','select','closing'].includes(round.phase);
const writers = round => round.ids.filter(id=>id !== round.answerer);
const submitted = (round,id) => Object.hasOwn(round.moves,id);
const topicKey = text => text.normalize('NFKC');
const topicKeys = new Set(HINT_TOPICS.map(topicKey));

export function updateHintSettings(saved,patch,ids) {
  requireGame(patch && typeof patch === 'object' && !Array.isArray(patch),'設定が無効です。',400);
  for (const [key,value] of Object.entries(patch)) {
    const field = HINT_FIELDS.find(item=>item.key===key);
    const valid = field && (field.type === 'player'
      ? value === null || ids.includes(value) : validSetting(field,value,{}));
    requireGame(valid,'設定値が範囲外です。',400);
  }
  const next = {...hintSettingsFor(saved,ids),...patch};
  if (Object.hasOwn(patch,'answerer') && !Object.hasOwn(patch,'setter')) next.setter = null;
  requireGame(!next.setter || next.answerer && next.answerer !== next.setter,
    '回答者を指定してから、回答者以外の人をお題決定者に選んでください。',400);
  return next;
}

function rotate(ids,previous) {
  if (!previous) return ids[0];
  if (!previous.answererLeft && ids.includes(previous.answerer)) return rightNeighbor(ids,previous.answerer);
  const index = previous.ids.indexOf(previous.answerer);
  const order = previous.ids.slice(index + 1).concat(previous.ids.slice(0,index));
  return order.find(id=>ids.includes(id)) ?? ids[0];
}

function drawTopic(session,previous,random = Math.random) {
  const used = new Set(session.usedTopics);
  let candidates = HINT_TOPICS.filter(topic=>!used.has(topicKey(topic)));
  if (!candidates.length) {
    session.usedTopics = [];
    candidates = HINT_TOPICS;
  }
  const previousKey = previous ? topicKey(previous) : null;
  const lastKey = session.lastTopic ? topicKey(session.lastTopic) : null;
  const different = candidates.filter(topic=>topicKey(topic) !== previousKey && topicKey(topic) !== lastKey);
  const other = candidates.filter(topic=>topicKey(topic) !== previousKey);
  const pool = different.length ? different : other.length ? other : candidates;
  return pool[Math.floor(random() * pool.length)];
}

export function startHint(s,players) {
  const session = s.hintSession ??= {correct:0,total:0,usedTopics:[]};
  delete session.interrupted;
  const ids = players.map(p=>p.id);
  const {seconds,answerSeconds,answerer:chosenAnswerer,setter:chosenSetter} = hintSettingsFor(s.hintSettings,ids);
  const answerer = chosenAnswerer ?? rotate(ids,session.previous);
  const setter = chosenSetter ?? rightNeighbor(ids,answerer);
  if (chosenAnswerer && chosenSetter) {
    s.players = moveRolesFirst(s.players,answerer,setter);
    players = moveRolesFirst(players,answerer,setter);
  }
  const order = players.map(p=>p.id);
  session.previous = {answerer,ids:order};
  s.hintSettings = {seconds,answerSeconds,answerer:null,setter:null};
  s.round = {
    id:crypto.randomUUID(),version:0,phase:'topic',ids:order,answerer,setter,judge:setter,
    candidate:drawTopic(session),topic:null,answer:null,moves:{},excluded:[],departed:[],
    turn:0,settings:{seconds,answerSeconds},timing:turnGrace(s.common),
  };
  // Keep the original seat credential across token rotations during reconnects.
  for (const player of players) player.wolfRecovery = player.token;
  return players;
}

function endHint(round,correct,reason = null) {
  round.outcome = {correct,reason};
  round.phase = 'result';
  round.version++;
}

function hintCards(round,{mask = false} = {}) {
  return writers(round).map(id=>{
    const text = round.moves[id]?.text ?? '';
    const enabled = Boolean(text && !round.excluded.includes(id));
    return {id,text:mask && !enabled ? '' : text,enabled};
  });
}

function startAnswerClock(round,now) {
  const clock = {
    turn:round.turn,version:0,timing:round.timing,
    settings:{seconds:hintAnswerSeconds(round.settings)},
  };
  beginTimedTurn(clock,now);
  round.answerClock = clock;
}

export function advanceHint(s,now) {
  const round = s.round;
  if (round.phase === 'result') return;
  if (round.departed.includes(round.answerer)) {
    s.hintSession.previous.answererLeft = true;
    endHint(round,false,'answererLeft');
    return;
  }
  const present = round.ids.filter(id=>!round.departed.includes(id));
  if (present.length < HINT_MIN_PLAYERS) {
    s.hintSession.interrupted = true;
    s.round = null;
    s.scope = crypto.randomUUID();
    s.players = s.players.filter(p=>!p.left);
    return;
  }
  if (round.departed.includes(round.judge)) {
    const start = round.ids.indexOf(round.judge);
    const order = round.ids.slice(start + 1).concat(round.ids.slice(0,start));
    const online = new Set(s.players.filter(p=>isOnline(p,now)).map(p=>p.id));
    const replacement = order.find(id=>id !== round.answerer && present.includes(id) && online.has(id));
    if (replacement) {
      round.judge = replacement;
      round.version++;
    }
  }
  if (round.phase === 'answer') {
    // A saved round from before the answer timer may already be in this phase.
    if (!round.answerClock) startAnswerClock(round,now);
    if (advanceTimedSelection(round.answerClock,now,()=>false)) endHint(round,false,'answerTimeout');
    return;
  }
  if (!writingHints(round)) return;
  const ids = writers(round);
  for (const id of round.departed) {
    if (!submitted(round,id)) recordTimedMove(round,id,1,()=>({text:''}));
  }
  const allReady = () => ids.every(id=>submitted(round,id));
  // An immutable last submission can open review without waiting out the network grace.
  if (allReady() || advanceTimedSelection(round,now,allReady,true)) {
    for (const id of ids) {
      if (!submitted(round,id)) recordTimedMove(round,id,1,()=>({text:''}));
    }
    round.phase = 'review';
    round.version++;
  }
}

export function actHint(s,id,action,now) {
  const r = s.round;
  requireGame(r && r.id === action.round,'対戦が切り替わりました。',409,'stale');
  requireGame(r.ids.includes(id) && !r.departed.includes(id),'対戦中のプレイヤーのみ操作できます。',403,'forbidden');
  if (action.type === 'hintSubmit') {
    requireGame(id !== r.answerer,'回答者はヒントを記入できません。',403,'forbidden');
    requireGame(writingHints(r) && acceptsTimedMove(r,action.turn,now),'ヒントの受付は終了しました。',409,'hintClosed');
    requireGame(!submitted(r,id),'このヒントは確定済みです。',409,'hintClosed');
    const automatic = action.automatic === true;
    requireGame(!automatic || r.phase === 'closing','時間切れ後に自動確定できます。',409,'hintClosed');
    const text = hintText(action.text,HINT_MAX_LENGTH);
    const blank = typeof action.text === 'string' && action.text.trim() === '';
    requireGame(text || automatic && blank,'ヒントを1〜20文字で入力してください。',400);
    recordTimedMove(r,id,1,()=>({text}));
    return;
  }
  if (action.type === 'hintAnswer' || action.type === 'hintPass') {
    requireGame(r.phase === 'answer' && id === r.answerer,'回答できるのは回答者です。',403,'forbidden');
    const clock = r.answerClock;
    requireGame(clock && acceptsTimedMove(clock,action.turn,now),'回答の受付時間外です。',409,'hintClosed');
    requireGame(action.automatic !== true || action.type === 'hintAnswer' && clock.phase === 'closing',
      '時間切れ後に回答を自動確定できます。',409,'hintClosed');
    if (action.type === 'hintPass') endHint(r,false,'pass');
    else {
      const answer = hintText(action.text,HINT_TOPIC_MAX_LENGTH);
      requireGame(answer,'回答を1〜60文字で入力してください。',400);
      r.answer = answer;
      r.phase = 'judge';
      r.version++;
    }
    return;
  }
  requireGame(r.version === action.version,'ゲームが進みました。最新の画面で操作してください。',409,'stale');
  if (['hintReroll','hintTopic'].includes(action.type)) {
    requireGame(r.phase === 'topic' && id === r.judge,'お題を決められるのは担当者です。',403,'forbidden');
    if (action.type === 'hintReroll') {
      r.candidate = drawTopic(s.hintSession,r.candidate);
      r.version++;
    } else {
      requireGame(['random','custom'].includes(action.source),'お題の選び方が無効です。',400);
      const topic = action.source === 'random' ? r.candidate : hintText(action.text,HINT_TOPIC_MAX_LENGTH);
      requireGame(topic,'お題を1〜60文字で入力してください。',400);
      const key = topicKey(topic);
      if (topicKeys.has(key) && !s.hintSession.usedTopics.includes(key)) s.hintSession.usedTopics.push(key);
      s.hintSession.lastTopic = topic;
      r.topic = topic;
      delete r.candidate;
      beginTimedTurn(r,now);
    }
  } else if (['hintToggle','hintReview'].includes(action.type)) {
    requireGame(r.phase === 'review' && id === r.judge,'照合を確定できるのはお題決定者です。',403,'forbidden');
    if (action.type === 'hintToggle') {
      requireGame(writers(r).includes(action.player) && submitted(r,action.player) &&
        r.moves[action.player].text && typeof action.enabled === 'boolean','白紙は有効にできません。',400);
      r.excluded = r.excluded.filter(player=>player !== action.player);
      if (!action.enabled) r.excluded.push(action.player);
      r.version++;
    } else if (hintCards(r).some(hint=>hint.enabled)) {
      r.phase = 'answer';
      startAnswerClock(r,now);
      r.version++;
    } else endHint(r,false,'noHints');
  } else if (action.type === 'hintJudge') {
    requireGame(r.phase === 'judge' && id === r.judge,'正誤を判定できるのはお題決定者です。',403,'forbidden');
    requireGame(typeof action.correct === 'boolean','正解か不正解を選んでください。',400);
    endHint(r,action.correct);
  }
}

export function hintView(r,id) {
  const participant = r.ids.includes(id) && !r.departed.includes(id);
  const writer = participant && r.answerer !== id;
  const view = {
    id:r.id,version:r.version,phase:r.phase,participant,answerer:r.answerer,
    topicSetter:r.judge,originalSetter:r.setter,
  };
  if (r.phase === 'result') return {...view,...hintResultData(r)};
  if (r.phase === 'topic' && writer && id === r.judge) view.candidate = r.candidate;
  if (r.phase !== 'topic' && writer) view.topic = r.topic;
  if (writingHints(r)) {
    const ids = writers(r);
    Object.assign(view,{turn:r.turn,startsAt:r.startsAt,endsAt:r.endsAt,
      total:ids.length,done:ids.filter(player=>submitted(r,player))});
    if (writer && submitted(r,id)) view.ownHint = r.moves[id].text;
  } else if (r.phase === 'review' && writer) view.hints = hintCards(r);
  else if (r.phase === 'answer' || r.phase === 'judge') {
    view.hints = hintCards(r,{mask:true});
    if (r.phase === 'judge') view.answer = r.answer;
    else if (r.answerClock) {
      const {turn,phase,startsAt,endsAt} = r.answerClock;
      view.answerClock = {turn,phase,startsAt,endsAt};
    }
  }
  return view;
}

function hintResultData(r) {
  return {
    topic:r.topic,answer:r.answer,outcome:r.outcome,hints:hintCards(r),answerer:r.answerer,
    originalSetter:r.setter,substitute:r.judge !== r.setter ? r.judge : null,settings:r.settings,
  };
}

export function hintHistorySnapshot(r,roster) {
  const details = {...hintResultData(r),roster};
  return {overview:{topic:r.topic,correct:r.outcome.correct},details};
}

export function canReadHintHistory(record) {
  return Array.isArray(record.roster) && Array.isArray(record.hints) &&
    typeof record.outcome?.correct === 'boolean' && record.settings;
}
