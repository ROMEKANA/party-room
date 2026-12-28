import {NUMBER_CLASH,NUMBER_CLASH_META} from '../../../shared/games/number-clash/metadata.js';
import {NUMBER_FIELDS,NUMBER_SETTINGS_KEY} from '../../../shared/games/number-clash/settings.js';
import {restoreDeclaredSettings} from '../../../shared/core/settings.js';
import {advanceNumberClash,checkNumberTurn,numberHistorySnapshot,numberSettings,numberView,recordNumberCard,startNumberClash} from './engine.js';

function readSettings(state) {
  return restoreDeclaredSettings(NUMBER_FIELDS,state[NUMBER_SETTINGS_KEY]);
}

export const numberClash = {
  id:NUMBER_CLASH,
  meta:NUMBER_CLASH_META,
  settings:{
    storageKey:NUMBER_SETTINGS_KEY,
    read:readSettings,
    apply:(state,patch)=>numberSettings(readSettings(state),patch),
  },
  start:(state,ids,now)=>startNumberClash(ids,readSettings(state),now,state.common),
  isFinished:round=>round.phase === 'result',
  operations:{
    numberCard:{
      concurrency:'turn',
      closedCode:'numberClosed',
      forbidden:'観戦中はカードを選べません。',
      advanceOnError:true,
      check:checkNumberTurn,
      handle:recordNumberCard,
    },
  },
  advance:advanceNumberClash,
  project(state,viewer,{active,roster}) {
    const round = state.round;
    return {
      fields:{[NUMBER_SETTINGS_KEY]:readSettings(state)},
      round:round ? numberView(round,viewer) : null,
      roundPlayers:round ? roster.map(player=>({
        ...player,mark:active && Object.hasOwn(round.moves,player.id) ? 'done' : null,
      })) : undefined,
    };
  },
  history:{
    snapshot:numberHistorySnapshot,
    canRead:record=>Array.isArray(record.ranking) && Array.isArray(record.roster) && record.settings,
  },
};
