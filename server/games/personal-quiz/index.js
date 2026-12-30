import {checkSettingsPatch,restoreDeclaredSettings} from '../../../shared/core/settings.js';
import {PERSONAL_QUIZ,QUIZ_FIELDS,QUIZ_META} from '../../../shared/games/personal-quiz/settings.js';
import {gameMembers,members,requireGame} from '../../room.js';
import {actRound,advanceRound,applyScore,canReadHistory,historySnapshot,nextRoles,recordDeparture,roundView,startRound} from './round.js';

const context = s=>({ids:gameMembers(s).map(p=>p.id)});
const read = s=>restoreDeclaredSettings(QUIZ_FIELDS,s.quizSettings,context(s));
const clearSeatRecovery = p=>delete p.quizRecovery;
const operations = ['quizReroll','quizTopic','quizAnswer','quizVerdict','quizFinish'];

export const personalQuiz = {
  resultParticipants:true,
  id:PERSONAL_QUIZ,meta:QUIZ_META,minimumClient:'14.0.0',
  continueOnDisconnect:true,rejectActionOnFinish:true,
  settings:{
    storageKey:'quizSettings',read,
    apply(s,patch) {
      const current = read(s);
      const changeParent = patch && Object.hasOwn(patch,'nominatedParent') && patch.nominatedParent !== current.nominatedParent;
      if (changeParent) {
        requireGame(!Object.hasOwn(patch,'nominatedSetter') || patch.nominatedSetter === null,
          '親を決めてからお題決定者を選んでください。',400);
        current.nominatedSetter = null;
      }
      const checked = checkSettingsPatch(QUIZ_FIELDS,current,patch,context(s));
      requireGame(checked.values,'設定値が範囲外です。',400);
      return checked.values;
    },
  },
  start(s,ids,now,players) {
    s.round = startRound(s,ids,read(s));
    s.quizSettings = {...s.round.settings,nominatedParent:null,nominatedSetter:null};
    for (const player of players) player.quizRecovery = player.token;
    return {roundAfterStart:true,players:s.round.ids.map(id=>players.find(p=>p.id === id))};
  },
  isFinished:r=>r.phase === 'result',
  advanceRoom:advanceRound,onFinished:applyScore,
  operations:Object.fromEntries(operations.map(type=>[type,{concurrency:'game',advanceOnError:true,handle:actRound}])),
  onScreenChange(s,next) {if (next !== PERSONAL_QUIZ) delete s.quizSession;},
  prepareRoom(s) {if (s.game !== PERSONAL_QUIZ) delete s.quizSession;},
  onRosterChanged(s) {
    if (s.quizSettings) s.quizSettings = read(s);
    const session = s.quizSession;
    if (s.game !== PERSONAL_QUIZ || !session) return;
    const joined = members(s).filter(p=>p.participation !== 'spectator' &&
      (!session.order.includes(p.id) || session.departed.includes(p.id))).map(p=>p.id);
    session.waiting = [...new Set([...(session.waiting ?? []).filter(id=>joined.includes(id)),...joined])];
  },
  onEmpty(s) {
    delete s.quizSession;
    if (s.quizSettings) s.quizSettings = read(s);
  },
  clearSeatRecovery,
  seatRecovery:p=>({quizRecovery:p.quizRecovery}),
  protectedSeat:(s,p,active)=>active && s.round.ids.includes(p?.id) ? p.quizRecovery : null,
  returningEntrant:(s,id)=>s.round.departed.includes(id),
  onLeave(s,p,active) {
    clearSeatRecovery(p);
    recordDeparture(s,p.id,active);
  },
  project(s,id,{roster}) {
    const settings = read(s);
    const ids = context(s).ids;
    const round = s.round ? roundView(s,id) : null;
    const next = round?.phase === 'result' && ids.length >= QUIZ_META.min ? nextRoles(s.quizSession,ids,settings) : null;
    return {
      fields:{
        quizSettings:settings,
        quizScores:s.quizSession?.scores ?? {},
        quizNext:next ? {parent:next.parent,setter:next.setter} : null,
      },
      round,
      roundPlayers:round ? roster.map(p=>({...p,mark:round.done?.includes(p.id) && !round.departed.includes(p.id) ? 'done' : null})) : undefined,
    };
  },
  history:{snapshot:historySnapshot,canRead:canReadHistory},
};
