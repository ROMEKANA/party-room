import {BLACK_WHITE_WAR,GAMES} from '../../../web/games.js';
import {WAR_DEFAULTS,WAR_CHOICES} from '../../../shared/games/black-white-war/black-white-war-rules.js';
import {advanceWar,canReadWarHistory,startWar,submitWarCard,updateWarSettings,warHistorySnapshot,warView} from './black-white-war.js';
import {restoreSettings,settingChoice} from '../../settings.js';

export const war = {
  id:BLACK_WHITE_WAR,meta:GAMES[BLACK_WHITE_WAR],minimumClient:'10.0.0',rejectActionOnFinish:true,
  settings:{
    storageKey:'warSettings',
    read:s=>restoreSettings(s.warSettings,WAR_DEFAULTS,(key,value)=>settingChoice(WAR_CHOICES,key,value)),
    apply:(s,patch)=>updateWarSettings({...WAR_DEFAULTS,...s.warSettings},patch),
  },
  start:(s,ids,now)=>startWar(ids,{...WAR_DEFAULTS,...s.warSettings},now,s.common),
  isFinished:r=>r.phase === 'result',
  advance:advanceWar,
  operations:{warCard:{concurrency:'turn',closedCode:'warClosed',advanceOnError:true,checkAuthority:false,handle:submitWarCard}},
  project(s,id,{roster}) {
    const result = s.round ? warView(s.round,id) : null;
    return {fields:{warSettings:{...WAR_DEFAULTS,...s.warSettings}},round:result,
      roundPlayers:result ? roster.map(p=>({...p,
        mark:result.done?.includes(p.id) ? 'done' : result.choosing?.includes(p.id) ? 'turn' : null,
      })) : undefined};
  },
  history:{snapshot:warHistorySnapshot,canRead:canReadWarHistory},
};
