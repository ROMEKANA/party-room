import {ADVANCED_MEMORY_BATTLE,BATTLE,BLACK_WHITE_WAR,CIRCLE,FOUR,HINT_GAME,JOB_BATTLE,MEMORY_BATTLE,NUMBER_CLASH,TIER,WEREWOLF} from '../web/games.js';
import {historyRegistry} from '../web/history-registry.js';
import {battleHistorySnapshot} from './battle.js';
import {circleHistorySnapshot} from './circle.js';
import {fourHistorySnapshot} from './four.js';
import {memoryHistorySnapshot} from './memory-battle.js';
import {canReadWarHistory,warHistorySnapshot} from './black-white-war.js';
import {canReadHintHistory,hintHistorySnapshot} from './hint-game.js';
import {numberHistorySnapshot} from './number-clash.js';
import {tierHistorySnapshot} from './tier-history.js';
import {wolfHistorySnapshot} from './werewolf.js';

const battleRecord = record=>Array.isArray(record.players) && record.outcome && record.previous?.actions && record.settings;
const rankingRecord = record=>Array.isArray(record.ranking) && Array.isArray(record.roster) && record.settings;

export const historyHandlers = historyRegistry([
  [TIER,{snapshot:tierHistorySnapshot,canRead:record=>Array.isArray(record.tiers) && Array.isArray(record.cards) && Array.isArray(record.players) && record.players.length > 0 && record.result}],
  [CIRCLE,{snapshot:circleHistorySnapshot,canRead:record=>Array.isArray(record.board?.players)}],
  [BATTLE,{snapshot:battleHistorySnapshot,canRead:battleRecord}],
  [JOB_BATTLE,{snapshot:battleHistorySnapshot,canRead:battleRecord}],
  [BLACK_WHITE_WAR,{snapshot:warHistorySnapshot,canRead:canReadWarHistory}],
  [HINT_GAME,{snapshot:hintHistorySnapshot,canRead:canReadHintHistory}],
  [NUMBER_CLASH,{snapshot:numberHistorySnapshot,canRead:rankingRecord}],
  [FOUR,{snapshot:fourHistorySnapshot,canRead:record=>Array.isArray(record.board) && record.pieces && record.settings}],
  [WEREWOLF,{snapshot:wolfHistorySnapshot,canRead:record=>Array.isArray(record.roster) && record.roles && record.scores}],
  [MEMORY_BATTLE,{snapshot:memoryHistorySnapshot,canRead:rankingRecord}],
  [ADVANCED_MEMORY_BATTLE,{snapshot:memoryHistorySnapshot,canRead:rankingRecord}],
]);
