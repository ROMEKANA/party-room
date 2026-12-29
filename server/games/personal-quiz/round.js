import {requireGame} from '../../room.js';
import {acceptsTimedMove,advanceTimedSelection,beginTimedTurn,recordTimedMove,turnGrace} from '../../timed-turn.js';
import {ANSWER_LIMIT,TOPIC_LIMIT,answering,quizText} from '../../../shared/games/personal-quiz/settings.js';
import {TOPICS} from './topics.js';

const choose = items=>items[Math.floor(Math.random()*items.length)];
const drawTopic = previous=>choose(TOPICS.filter(topic=>topic !== previous));
const submitted = (r,id)=>Object.hasOwn(r.moves,id);
const isParticipant = (r,id)=>r.ids.includes(id) && !r.departed.includes(id);

export function nextRoles(session,ids,settings) {
  const previous = session?.order ?? [];
  const retained = previous.filter(id=>ids.includes(id) && !session.departed.includes(id));
  const arrived = (session?.waiting ?? []).filter(id=>ids.includes(id));
  const order = [...new Set([...retained,...arrived,...ids])];
  const anchor = previous.indexOf(session?.parent);
  const successors = previous.slice(anchor+1).concat(previous.slice(0,anchor));
  const parent = settings.nominatedParent ?? (session
    ? successors.find(id=>retained.includes(id)) ?? order[0] : choose(order));
  const setter = settings.nominatedSetter ?? order[(order.indexOf(parent)+1)%order.length];
  if (settings.nominatedSetter !== null) {
    order.splice(order.indexOf(setter),1);
    order.splice((order.indexOf(parent)+1)%order.length,0,setter);
  }
  return {order,parent,setter};
}

export function startRound(s,ids,settings) {
  const {order,parent,setter} = nextRoles(s.quizSession,ids,settings);
  const session = s.quizSession ??= {number:0,scores:{}};
  Object.assign(session,{order,parent,departed:[],waiting:[],number:session.number+1});
  const respondents = order.filter(id=>settings.setterAnswers || id !== setter);
  return {
    id:crypto.randomUUID(),version:0,turn:0,phase:'topic',ids:order,departed:[],
    number:session.number,parent,setter,respondents,settings,timing:turnGrace(s.common),
    candidate:drawTopic(),verdicts:{},
  };
}

export function recordDeparture(s,id,active) {
  const session = s.quizSession;
  if (session) {
    delete session.scores[id];
    session.waiting = (session.waiting ?? []).filter(player=>player !== id);
    if (session.order.includes(id) && !session.departed.includes(id)) session.departed.push(id);
  }
  if (active && isParticipant(s.round,id)) {
    s.round.departed.push(id);
    s.round.version++;
  }
}

function operator(s,role) {
  if (isParticipant(s.round,role)) return role;
  return isParticipant(s.round,s.host) ? s.host : null;
}

export function advanceRound(s,now) {
  const r = s.round;
  if (!answering(r.phase)) return;
  const ready = ()=>r.respondents.every(id=>submitted(r,id) || r.departed.includes(id));
  if (advanceTimedSelection(r,now,ready,true)) {
    r.phase = 'judge';
    r.version++;
  }
}

function submitAnswer(r,id,a,now) {
  requireGame(r.respondents.includes(id),'このラウンドの回答対象ではありません。',403,'forbidden');
  const receiving = a.automatic === true ? r.phase === 'closing' : r.phase === 'select';
  requireGame(receiving && acceptsTimedMove(r,a.turn,now) && !submitted(r,id),
    '回答は確定済みか、受付が終了しました。',409,'quizClosed');
  const text = quizText(a.text,ANSWER_LIMIT);
  requireGame(text,'回答を1〜20文字で入力してください。',400);
  recordTimedMove(r,id,1,()=>({text}));
}

function selectTopic(s,id,a,now) {
  const r = s.round;
  requireGame(r.phase === 'topic','お題は確定済みです。',409,'stale');
  requireGame(id === operator(s,r.setter),'お題を決められるのはお題決定者か代行者です。',403,'forbidden');
  if (a.type === 'quizReroll') {
    r.candidate = drawTopic(r.candidate);
    r.version++;
    return;
  }
  requireGame(['random','custom'].includes(a.source),'お題の選び方が無効です。',400);
  const topic = a.source === 'random' ? r.candidate : quizText(a.text,TOPIC_LIMIT);
  requireGame(topic,'お題を1〜60文字で入力してください。',400);
  r.topic = topic;
  delete r.candidate;
  beginTimedTurn(r,now);
}

const predictions = r=>r.respondents.filter(id=>id !== r.parent);

function judge(s,id,a) {
  const r = s.round;
  requireGame(r.phase === 'judge','判定できるのは回答の公開後です。',409,'stale');
  requireGame(id === operator(s,r.parent),'判定できるのは親か代行者です。',403,'forbidden');
  const targets = predictions(r);
  if (a.type === 'quizVerdict') {
    requireGame(targets.includes(a.player) && typeof a.correct === 'boolean','判定対象または判定が無効です。',400);
    r.verdicts = {...r.verdicts,[a.player]:a.correct};
  } else {
    requireGame(targets.every(player=>Object.hasOwn(r.verdicts,player)),'すべての回答を判定してください。');
    r.phase = 'result';
  }
  r.version++;
}

export function actRound(s,id,a,now) {
  const r = s.round;
  requireGame(r && a.round === r.id,'ラウンドが切り替わりました。',409,'stale');
  requireGame(isParticipant(r,id),'ラウンド参加者のみ操作できます。',403,'forbidden');
  if (a.type === 'quizAnswer') return submitAnswer(r,id,a,now);
  requireGame(a.version === r.version,'ゲームが進みました。最新の画面で操作してください。',409,'stale');
  if (a.type === 'quizReroll' || a.type === 'quizTopic') return selectTopic(s,id,a,now);
  return judge(s,id,a);
}

function answers(r,showVerdicts) {
  return r.respondents.map(id=>({
    id,text:r.moves[id]?.text ?? '',
    ...(showVerdicts && Object.hasOwn(r.verdicts,id) ? {correct:r.verdicts[id]} : {}),
  }));
}

export function roundView(s,id) {
  const r = s.round;
  const {phase,parent,setter,number} = r;
  const view = {id:r.id,version:r.version,phase,parent,setter,number,departed:r.departed,
    respondent:r.respondents.includes(id) && isParticipant(r,id)};
  if (phase === 'topic') {
    view.topicOperator = operator(s,setter);
    if (id === view.topicOperator) view.candidate = r.candidate;
    return view;
  }
  const done = r.respondents.filter(player=>submitted(r,player));
  Object.assign(view,{topic:r.topic,done,total:r.respondents.length});
  if (answering(phase)) {
    return {...view,turn:r.turn,startsAt:r.startsAt,endsAt:r.endsAt,closesAt:r.closesAt};
  }
  const judging = phase === 'judge';
  const judgeId = judging ? operator(s,parent) : null;
  return {...view,judgeId,answers:answers(r,!judging || id === judgeId)};
}

export function applyScore(s) {
  const r = s.round;
  const scores = s.quizSession.scores;
  for (const id of predictions(r)) {
    if (r.verdicts[id] && !r.departed.includes(id)) {
      Object.defineProperty(scores,id,{value:(Object.hasOwn(scores,id) ? scores[id] : 0)+1,
        enumerable:true,configurable:true,writable:true});
    }
  }
}

export function historySnapshot(r,roster) {
  const entries = answers(r,true);
  return {
    overview:{topic:r.topic,number:r.number,parent:r.parent,correct:entries.filter(a=>a.correct === true).length,total:entries.length-1},
    details:{setter:r.setter,roster:roster.map(player=>({...player,name:player.id,
      role:player.id === r.parent ? 'parent' : player.id === r.setter ? 'setter' : null,
      respondent:r.respondents.includes(player.id),
    })),answers:entries.map(a=>({...a,points:a.correct === true ? 1 : 0})),settings:{...r.settings,...r.timing}},
  };
}

export function canReadHistory(r) {
  if (!Number.isInteger(r.number) || typeof r.topic !== 'string' || !r.settings ||
      !Array.isArray(r.roster) || !Array.isArray(r.answers) || r.parent === r.setter) return false;
  const ids = r.roster.filter(p=>p?.respondent).map(p=>p.id);
  return ids.includes(r.parent) && r.roster.some(p=>p?.id === r.setter) &&
    ids.length === r.answers.length && r.answers.every((a,index)=>a?.id === ids[index] &&
      typeof a.text === 'string' && (a.id === r.parent ? a.correct === undefined : typeof a.correct === 'boolean'));
}
