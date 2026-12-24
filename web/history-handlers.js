import {ADVANCED_MEMORY_BATTLE,BATTLE,BLACK_WHITE_WAR,CIRCLE,FOUR,HINT_GAME,JOB_BATTLE,MEMORY_BATTLE,NUMBER_CLASH,TIER,WEREWOLF} from './games.js';
import {historyRegistry} from './history-registry.js';
import {battleHistoryHandler} from './battle.js';
import {circleHistoryHandler} from './circle.js';
import {fourHistoryHandler} from './four.js';
import {memoryHistoryHandler} from './memory-battle.js';
import {hintHistoryHandler} from './hint-game.js';
import {warHistoryHandler} from './black-white-war.js';
import {numberHistoryHandler} from './number-clash.js';
import {tierHistoryHandler} from './tier-history.js';
import {wolfHistoryHandler} from './werewolf.js';

export const historyHandlers = historyRegistry([
  [TIER,tierHistoryHandler],
  [CIRCLE,circleHistoryHandler],
  [BATTLE,battleHistoryHandler],
  [JOB_BATTLE,battleHistoryHandler],
  [BLACK_WHITE_WAR,warHistoryHandler],
  [HINT_GAME,hintHistoryHandler],
  [NUMBER_CLASH,numberHistoryHandler],
  [FOUR,fourHistoryHandler],
  [WEREWOLF,wolfHistoryHandler],
  [MEMORY_BATTLE,memoryHistoryHandler],
  [ADVANCED_MEMORY_BATTLE,memoryHistoryHandler],
]);
