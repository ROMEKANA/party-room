import {FOUR} from '../../games.js';
import {FOUR_RULES,fourSettings,fourUI,fourResult,fourPlayer,fourHistoryHandler} from './four.js';
import {el} from '../../core/dom.js';

export const four = {
  id:FOUR,screen:{playClass:'four-screen',resultClass:'four-results',showResultTitle:s=>s.players.some(p=>p.id===s.me && p.spectator)},
  create() {
    const ui = fourUI();
    return {reset:ui.reset,render(root,s,send,now) {
      if (s.playing) ui.render(root,s,send,now);
      else fourResult(root,s.round,s.roundPlayers);
    }};
  },
  settingsView:{render:fourSettings,tabs:['基本','詳細'],key:s=>[s.fourSettings,s.players]},
  rules:FOUR_RULES,
  player:(entry,s)=>fourPlayer(entry,s.round.pieces,s.round.order),
  history:fourHistoryHandler,
  artwork(root) {
    root.classList.add('four-art');
    const grid = el('span','four-art-grid');
    for (const piece of ['', '', 'red','', '', 'blue','red','', 'blue','red','blue','yellow',
      'red','blue','green','green']) {
      const dot = el('b','four-piece');
      dot.dataset.piece = piece;
      grid.append(dot);
    }
    root.append(grid);
  },
  operations:{fourColumn:{independent:true,closedCode:'fourClosed',sound:'select',
    isCurrent:(fields,base,r)=>r.own?.sequence === fields.sequence && r.turn === base.turn}},
  resultSound:r=>r.outcome?.winner === null ? 'draw' : 'finish',
  publicSound(r,old) {
    if (r.phase === 'select' && (old.phase !== r.phase || old.turn !== r.turn)) return 'ready';
    if (r.animation?.drops.length && (old.phase !== r.phase || old.turn !== r.turn)) return 'drop';
  },
};
