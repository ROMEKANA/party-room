import {el} from './core/dom.js';
import {renderPlayers} from './player-display.js';

export function historyParticipants(body,players,options) {
  const roster = el('section','players');
  roster.setAttribute('aria-label','対戦時の参加者');
  body.append(roster);
  renderPlayers(roster,players,options);
}

export const historyCount = record=>record.count+'人';
