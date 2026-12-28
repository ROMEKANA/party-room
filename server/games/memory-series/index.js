import {ADVANCED_MEMORY_BATTLE,GAMES,MEMORY_BATTLE} from '../../../web/games.js';
import {ADVANCED_MEMORY_DEFAULTS,MEMORY_CHOICES,MEMORY_DEFAULTS} from '../../../shared/games/memory-series/memory-battle-rules.js';
import {advanceMemoryBattle,memoryHistorySnapshot,memorySettingsFor,memorySettingsKey,memoryView,startMemoryBattle,submitMemoryCard,updateMemorySettings} from './memory-battle.js';
import {departedPlayers} from '../../room.js';
import {restoreSettings,settingChoice} from '../../settings.js';

function registerMemory(id,advanced) {
  const storageKey = memorySettingsKey(advanced);
  const defaults = advanced ? ADVANCED_MEMORY_DEFAULTS : MEMORY_DEFAULTS;
  return {
    id,meta:GAMES[id],rejectActionOnFinish:true,
    settings:{
      storageKey,
      read:s=>restoreSettings(s[storageKey],defaults,(key,value)=>settingChoice(MEMORY_CHOICES,key,value)),
      apply:(s,patch)=>updateMemorySettings(s[storageKey],patch,advanced),
    },
    start:(s,ids,now)=>startMemoryBattle(ids,s[storageKey],now,s.common,Math.random,advanced),
    isFinished:r=>r.phase==='result',
    advance:advanceMemoryBattle,
    operations:{memoryCard:{concurrency:'turn',closedCode:'memoryClosed',advanceOnError:true,checkAuthority:false,
      handle:(r,id,a,now,s)=>submitMemoryCard(r,id,a,now,departedPlayers(s))}},
    project(s,id,{roster}) {
      return {fields:{memorySettings:memorySettingsFor(s[storageKey],advanced)},
        round:s.round ? memoryView(s.round,id) : null,roundPlayers:s.round ? roster : undefined};
    },
    history:{snapshot:memoryHistorySnapshot,canRead:r=>Array.isArray(r.ranking) && Array.isArray(r.roster) && r.settings},
  };
}

export const memory = registerMemory(MEMORY_BATTLE,false);
export const advancedMemory = registerMemory(ADVANCED_MEMORY_BATTLE,true);
