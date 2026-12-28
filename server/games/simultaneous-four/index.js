import {FOUR,GAMES} from '../../../web/games.js';
import {FOUR_DEFAULTS,FOUR_CHOICES} from '../../../shared/games/simultaneous-four/four-rules.js';
import {advanceFour,fourHistorySnapshot,fourSettings,fourView,startFour,submitFour} from './four.js';
import {gameMembers} from '../../room.js';
import {restoreSettings,settingChoice} from '../../settings.js';

function read(state) {
  const ids = gameMembers(state).map(player=>player.id);
  return restoreSettings(state.fourSettings,FOUR_DEFAULTS,
    (key,value)=>settingChoice(FOUR_CHOICES,key,value) || key === 'starter' && ids.includes(value));
}

export const four = {
  id:FOUR,meta:GAMES[FOUR],
  settings:{storageKey:'fourSettings',read,apply:(state,patch)=>
    fourSettings({...FOUR_DEFAULTS,...state.fourSettings},patch,gameMembers(state).map(p=>p.id))},
  start:(state,ids,now)=>startFour(ids,{...FOUR_DEFAULTS,...state.fourSettings},now,state.common),
  isFinished:round=>round.phase === 'result',
  advance:advanceFour,
  operations:{fourColumn:{concurrency:'turn',closedCode:'fourClosed',advanceOnError:true,checkAuthority:false,handle:submitFour}},
  onRosterChanged(state,{orderChanged = false,membershipChanged = false} = {}) {
    if (state.fourSettings && (orderChanged || membershipChanged ||
        !gameMembers(state).some(p=>p.id === state.fourSettings.starter))) delete state.fourSettings.starter;
  },
  project(s,id,{active,roster}) {
    const r = s.round;
    return {fields:{fourSettings:{starter:gameMembers(s)[0]?.id ?? null,...FOUR_DEFAULTS,...s.fourSettings}},
      round:r ? fourView(r,id) : null,
      roundPlayers:r ? roster.map(p=>({...p,mark:active && (r.phase === 'drop'
        ? r.submitted.includes(p.id) : Object.hasOwn(r.moves,p.id)) ? 'done' : null})) : undefined};
  },
  history:{snapshot:fourHistorySnapshot,canRead:r=>Array.isArray(r.board) && r.pieces && r.settings},
};
