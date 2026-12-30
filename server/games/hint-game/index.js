import {HINT_GAME,GAMES} from '../../../web/games.js';
import {hintSettingsFor} from '../../../shared/games/hint-game/hint-rules.js';
import {actHint,advanceHint,canReadHintHistory,hintHistorySnapshot,hintView,HINT_OPERATIONS,startHint,updateHintSettings} from './hint-game.js';
import {gameMembers} from '../../room.js';

const ids = s=>gameMembers(s).map(p=>p.id);
const read = s=>hintSettingsFor(s.hintSettings,ids(s));

export const hint = {
  resultParticipants:true,
  id:HINT_GAME,meta:GAMES[HINT_GAME],minimumClient:'11.0.1',rejectActionOnFinish:true,
  continueOnDisconnect:true,
  settings:{storageKey:'hintSettings',read,apply:(s,patch)=>updateHintSettings(s.hintSettings,patch,ids(s))},
  start(s,ids,now,players) {return {roundAfterStart:true,players:startHint(s,players)};},
  isFinished:r=>r.phase === 'result',
  advanceRoom:advanceHint,
  operations:Object.fromEntries(HINT_OPERATIONS.map(type=>[type,{concurrency:'game',advanceOnError:true,handle:actHint}])),
  onScreenChange(s,next) {if (next !== HINT_GAME) delete s.hintSession;},
  prepareRoom(s) {if (s.game !== HINT_GAME) delete s.hintSession;},
  onEmpty(s) {
    delete s.hintSession;
    if (s.hintSettings) s.hintSettings = hintSettingsFor(s.hintSettings,[]);
  },
  onRosterChanged(s) {if (s.hintSettings) s.hintSettings = read(s);},
  protectedSeat:(s,p,active)=>active && s.round?.ids.includes(p?.id) ? p.wolfRecovery : null,
  returningEntrant:(s,id)=>s.round.departed.includes(id),
  onLeave(s,p,active) {
    if (active && s.round.ids.includes(p.id) && !s.round.departed.includes(p.id)) {
      s.round.departed.push(p.id);
      s.round.version++;
      delete p.wolfRecovery;
    }
  },
  onFinished(s) {
    s.hintSession.total++;
    if (s.round.outcome.correct) s.hintSession.correct++;
  },
  project(s,id,{roster}) {
    const {correct = 0,total = 0,interrupted = false} = s.hintSession ?? {};
    const result = s.round ? hintView(s.round,id) : null;
    return {fields:{hintSettings:read(s),hintScore:{correct,total},...(interrupted ? {hintInterrupted:true} : {})},
      round:result,roundPlayers:result ? roster.map(p=>({...p,mark:result.done?.includes(p.id) ? 'done' : null})) : undefined};
  },
  history:{snapshot:hintHistorySnapshot,canRead:canReadHintHistory},
};
