import {historyRegistry} from '../shared/core/history-registry.js';
import {clientGames} from './core/game-registration.js';

export const historyHandlers = historyRegistry([...clientGames].map(([id,game])=>[id,game.history]));
