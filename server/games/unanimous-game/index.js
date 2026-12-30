import {GAMES} from '../../../web/games.js';
import {checkSettingsPatch,restoreDeclaredSettings} from '../../../shared/core/settings.js';
import {UNANIMOUS_FIELDS,UNANIMOUS_GAME} from '../../../shared/games/unanimous-game/settings.js';
import {gameMembers,requireGame} from '../../room.js';
import {actRound,advanceRound,canReadHistory,historySnapshot,roundView,startRound} from './round.js';

const context = s=>({ids:gameMembers(s).map(p=>p.id)});
const read = s=>restoreDeclaredSettings(UNANIMOUS_FIELDS,s.unanimousSettings,context(s));
const clearSeatRecovery = player=>delete player.unanimousRecovery;
const operations = ['unanimousReroll','unanimousTopic','unanimousAnswer','unanimousReveal','unanimousJudge'];

export const unanimous = {
  resultParticipants:true,
  id:UNANIMOUS_GAME,meta:GAMES[UNANIMOUS_GAME],minimumClient:'14.0.4',
  continueOnDisconnect:true,rejectActionOnFinish:true,
  settings:{storageKey:'unanimousSettings',read,apply(s,patch) {
    const checked = checkSettingsPatch(UNANIMOUS_FIELDS,read(s),patch,context(s));
    requireGame(checked.values,'設定値が範囲外です。',400);
    return checked.values;
  }},
  start(s,ids,now,players) {
    const settings = read(s);
    s.unanimousSettings = {...settings,setter:null};
    return startRound(s,ids,settings,players);
  },
  isFinished:r=>r.phase === 'result',advanceRoom:advanceRound,
  operations:Object.fromEntries(operations.map(type=>[type,{concurrency:'game',advanceOnError:true,handle:actRound}])),
  onScreenChange(s,next) {if (next !== UNANIMOUS_GAME) delete s.unanimousSession;},
  prepareRoom(s) {if (s.game !== UNANIMOUS_GAME) delete s.unanimousSession;},
  onEmpty(s) {
    delete s.unanimousSession;
    if (s.unanimousSettings) s.unanimousSettings = read(s);
  },
  clearSeatRecovery,
  seatRecovery:p=>({unanimousRecovery:p.unanimousRecovery}),
  protectedSeat:(s,p,active)=>active && s.round.ids.includes(p?.id) ? p.unanimousRecovery : null,
  returningEntrant:(s,id)=>s.round.departed.includes(id),
  onLeave(s,p,active) {
    clearSeatRecovery(p);
    const previous = s.unanimousSession?.previous;
    if (previous?.setter === p.id) previous.left = true;
    if (!active || !s.round.ids.includes(p.id) || s.round.departed.includes(p.id)) return;
    s.round.departed.push(p.id);
    s.round.version++;
  },
  onFinished(s) {
    const score = s.unanimousSession;
    score.total++;
    if (s.round.outcome.success) {
      score.successes++;
      score.streak++;
    } else score.streak = 0;
  },
  project(s,id,{roster}) {
    const {successes = 0,total = 0,streak = 0,interrupted = false,previous} = s.unanimousSession ?? {};
    const round = s.round ? roundView(s,id) : null;
    return {fields:{unanimousSettings:read(s),unanimousScore:{successes,total,streak},unanimousInterrupted:interrupted,unanimousHasPrevious:Boolean(previous)},
      round,roundPlayers:round ? roster.map(p=>({...p,mark:round.done?.includes(p.id) ? 'done' : null})) : undefined};
  },
  history:{snapshot:historySnapshot,canRead:canReadHistory},
};
