import {checkSettingsPatch,restoreDeclaredSettings} from '../../../shared/core/settings.js';
import {NUMBER_WAVELENGTH,WAVELENGTH_FIELDS,WAVELENGTH_META} from '../../../shared/games/number-wavelength/settings.js';
import {gameMembers,requireGame} from '../../room.js';
import {actRound,advanceRound,canReadHistory,historySnapshot,onLeave,roundView,startRound} from './round.js';

const context = s=>({ids:gameMembers(s).map(player=>player.id)});
const read = s=>restoreDeclaredSettings(WAVELENGTH_FIELDS,s.wavelengthSettings,context(s));
const operations = ['wavelengthReroll','wavelengthTopic','wavelengthAnswer','wavelengthReveal'];

export const numberWavelength = {
  resultParticipants:true,
  id:NUMBER_WAVELENGTH,meta:WAVELENGTH_META,minimumClient:'13.0.0',
  continueOnDisconnect:true,rejectActionOnFinish:true,
  settings:{storageKey:'wavelengthSettings',read,apply(s,patch) {
    const checked = checkSettingsPatch(WAVELENGTH_FIELDS,read(s),patch,context(s));
    requireGame(checked.values,'設定値が範囲外です。',400);
    return checked.values;
  }},
  start(s,ids,now) {
    const settings = read(s);
    if (settings.mode === 'topic') s.wavelengthSettings = {...settings,setter:null};
    return startRound(s,ids,now,settings);
  },
  isFinished:r=>r.phase === 'result',
  advanceRoom:advanceRound,
  operations:Object.fromEntries(operations.map(type=>[type,{concurrency:'game',advanceOnError:true,handle:actRound}])),
  onScreenChange(s,next) {if (next !== NUMBER_WAVELENGTH) delete s.wavelengthSession;},
  prepareRoom(s) {if (s.game !== NUMBER_WAVELENGTH) delete s.wavelengthSession;},
  onEmpty(s) {
    delete s.wavelengthSession;
    if (s.wavelengthSettings) s.wavelengthSettings = {...s.wavelengthSettings,setter:null};
  },
  returningEntrant:(s,id)=>s.round.departed.includes(id),
  onLeave(s,player,active) {if (active) onLeave(s,player.id);},
  onFinished(s) {
    s.wavelengthSession.total++;
    if (s.round.success) s.wavelengthSession.clears++;
  },
  project(s,id,{roster}) {
    const {clears = 0,total = 0,previous} = s.wavelengthSession ?? {};
    const round = s.round ? roundView(s.round,id) : null;
    return {
      fields:{wavelengthSettings:read(s),wavelengthScore:{clears,total},wavelengthHasPrevious:Boolean(previous)},
      round,roundPlayers:round ? roster.map(player=>({...player,mark:round.done?.includes(player.id) ? 'done' : null})) : undefined,
    };
  },
  history:{snapshot:historySnapshot,canRead:canReadHistory},
};
