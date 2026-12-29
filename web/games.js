import {PERSONAL_QUIZ as quizId,QUIZ_META} from '../shared/games/personal-quiz/settings.js';
import {NUMBER_WAVELENGTH as wavelengthId,WAVELENGTH_META} from '../shared/games/number-wavelength/settings.js';
import {UNANIMOUS_GAME as unanimousId,UNANIMOUS_MIN,UNANIMOUS_MAX} from '../shared/games/unanimous-game/settings.js';
import {NUMBER_CLASH as numberClashId,NUMBER_CLASH_META} from '../shared/games/number-clash/metadata.js';
import {WOLF_MIN,WOLF_MAX} from '../shared/games/werewolf/werewolf-rules.js';
import {HINT_MIN_PLAYERS} from '../shared/games/hint-game/hint-rules.js';

export const WEREWOLF = 'werewolf';
export const TIER = 'tier';
export const DEFAULT_GAME_ID = TIER;
export const CIRCLE = 'circle-cross';
export const BATTLE = 'unknown-battle';
export const JOB_BATTLE = 'job-battle';
export const BLACK_WHITE_WAR = 'black-white-war';
export const NUMBER_CLASH = numberClashId;
export const MEMORY_BATTLE = 'memory-battle';
export const ADVANCED_MEMORY_BATTLE = 'advanced-memory-battle';
export const isMemoryBattle = game => game === MEMORY_BATTLE || game === ADVANCED_MEMORY_BATTLE;
export const HINT_GAME = 'hint-game';
export const NUMBER_WAVELENGTH = wavelengthId;
export const UNANIMOUS_GAME = unanimousId;
export const PERSONAL_QUIZ = quizId;
export const FOUR = 'simultaneous-four';
export const isBattle = game => game === BATTLE || game === JOB_BATTLE;
export const GAMES = {
  [TIER]: {title:'みんなでtier表', min:2, max:10},
  [CIRCLE]: {title:'Circle & Cross', min:2, max:6},
  [BATTLE]: {title:'名前の知らないあのゲーム', min:2, max:10, modeMax:{boss:4}},
  [JOB_BATTLE]: {title:'真・名前の知らないあのゲーム', min:2, max:10},
  [NUMBER_CLASH]: NUMBER_CLASH_META,
  [FOUR]: {title:'せーので四目', min:2, max:4},
  [WEREWOLF]: {title:'人狼ゲーム', min:WOLF_MIN, max:WOLF_MAX},
  [MEMORY_BATTLE]: {title:'バトル神経衰弱', min:2, max:10},
  [ADVANCED_MEMORY_BATTLE]: {title:'真・バトル神経衰弱', min:2, max:10},
  [BLACK_WHITE_WAR]: {title:'白黒戦争', min:2, max:2},
  [HINT_GAME]: {title:'ヒントかぶっちゃだめよ', min:HINT_MIN_PLAYERS, max:10},
  [UNANIMOUS_GAME]: {title:'全員一致ゲーム', min:UNANIMOUS_MIN, max:UNANIMOUS_MAX},
  [NUMBER_WAVELENGTH]: WAVELENGTH_META,
  [PERSONAL_QUIZ]: QUIZ_META,
};
export const GAME_IDS = Object.keys(GAMES);
