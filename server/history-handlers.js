import {ADVANCED_MEMORY_BATTLE,BATTLE,CIRCLE,FOUR,JOB_BATTLE,MEMORY_BATTLE,NUMBER_CLASH,TIER,WEREWOLF} from '../web/games.js';
import {historyRegistry} from '../web/history-registry.js';
import {battleHistorySnapshot} from './battle.js';
import {circleHistorySnapshot} from './circle.js';
import {fourHistorySnapshot} from './four.js';
import {memoryHistorySnapshot} from './memory-battle.js';
import {numberHistorySnapshot} from './number-clash.js';
import {tierHistorySnapshot} from './tier-history.js';
import {wolfHistorySnapshot} from './werewolf.js';

export const historyHandlers = historyRegistry([
  [TIER,tierHistorySnapshot],
  [CIRCLE,circleHistorySnapshot],
  [BATTLE,battleHistorySnapshot],
  [JOB_BATTLE,battleHistorySnapshot],
  [NUMBER_CLASH,numberHistorySnapshot],
  [FOUR,fourHistorySnapshot],
  [WEREWOLF,wolfHistorySnapshot],
  [MEMORY_BATTLE,memoryHistorySnapshot],
  [ADVANCED_MEMORY_BATTLE,memoryHistorySnapshot],
]);
