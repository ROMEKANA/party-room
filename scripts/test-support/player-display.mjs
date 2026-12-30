import {roomPlayerEntries} from '../../web/player-display.js';
import {clientGames} from '../../web/core/game-registration.js';

export function displayedPlayers(state) {
  return roomPlayerEntries(state,clientGames.get(state.game));
}
