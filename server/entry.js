import {tier} from './games/tier/index.js';
import {werewolf} from './games/werewolf/index.js';
import {battle,jobBattle} from './games/battle-series/index.js';
import {memory,advancedMemory} from './games/memory-series/index.js';
import {four} from './games/simultaneous-four/index.js';
import {war} from './games/black-white-war/index.js';
import {personalQuiz} from './games/personal-quiz/index.js';
import {numberWavelength} from './games/number-wavelength/index.js';
import {unanimous} from './games/unanimous-game/index.js';
import {hint} from './games/hint-game/index.js';
import {circle} from './games/circle-cross/index.js';
import {numberClash} from './games/number-clash/index.js';
import {api as handle} from './api.js';
import {GAME_IDS} from '../web/games.js';
import {gameRegistry} from '../shared/core/game-registry.js';

export const serverGames = gameRegistry(GAME_IDS,[numberClash,four,war,hint,circle,battle,jobBattle,memory,advancedMemory,tier,werewolf,unanimous,numberWavelength,personalQuiz],[],['start','isFinished','project']);

export function api(request,db,now) {
  return handle(request,db,now,serverGames);
}
