import {BLACK_WHITE_WAR} from '../../games.js';
import {WAR_RULES,blackWhiteWarUI,warHistoryHandler,warSettings,warResult} from './black-white-war.js';
import {el} from '../../core/dom.js';

export const war = {
  id:BLACK_WHITE_WAR,screen:{playClass:'war-screen',resultClass:'war-results'},
  create() {
    const ui = blackWhiteWarUI();
    return {reset:ui.reset,render(root,s,send,now) {
      if (s.playing) ui.render(root,s,send,now);
      else warResult(root,s.round);
    }};
  },
  settingsView:{render:warSettings,tabs:['基本','詳細'],key:s=>s.warSettings},
  rules:WAR_RULES,history:warHistoryHandler,
  artwork(root) {
    root.classList.add('war-art');
    root.append(el('b','war-black','1'),el('b','war-white','8'));
  },
  operations:{warCard:{independent:true,closedCode:'warClosed',sound:'place',
    isCurrent:(fields,base,r)=>r.turn === base.turn && r.own === fields.card}},
  publicSound(r,old,state) {
    if (r.phase === 'judgment' && (old.phase !== r.phase || old.number !== r.number)) {
      return r.judgment === null ? 'draw' : !r.ids.includes(state.me) || r.judgment === state.me ? 'score' : 'miss';
    }
    if (r.colors?.some((color,index)=>color !== null && (old.number !== r.number || old.colors?.[index] === null))) return 'reveal';
  },
};
