// Keep the previous browser module URL available during the migration.
import {numberClashUI,NUMBER_RULES,numberHistoryHandler,numberHistory,numberRanking} from './games/number-clash/screen.js';
import {numberClash} from './games/number-clash/index.js';
import {registeredSettings} from './core/registered-screen.js';

export {numberClashUI,NUMBER_RULES,numberHistoryHandler,numberHistory,numberRanking};

export function numberSettings(root,state,send,tab = null) {
  registeredSettings(root,numberClash,tab === 1 ? 'detail' : 'basic',()=>state,send,tab === null);
}
