import {ADVANCED_MEMORY_BATTLE,MEMORY_BATTLE} from '../../games.js';
import {memoryBattleUI,memoryBonusRules,memoryHistoryHandler,memoryPlayer,memoryResult,memoryRules,memorySettings} from './memory-battle.js';
import {button,el} from '../../core/dom.js';

function memoryCue(r,old) {
  if (r.phase === 'reveal' && (old.phase !== 'reveal' || r.effect.at !== old.effect?.at ||
      r.effect.kind !== old.effect?.kind)) {
    if (r.effect.kind === 'trap') return 'hit';
    if (r.effect.kind === 'pair') return 'score';
    if (r.effect.kind === 'bonus') {
      if ([20,30,40,60,80,90,100].includes(r.effect.value)) return 'power';
      return;
    }
    if (r.effect.kind === 'miss') return 'reveal';
  }
  if (r.phase === 'select' && !r.bonus && r.turn === old.turn &&
      r.board.some((card,index)=>card !== null && old.board[index] === null)) return 'reveal';
}

function registerMemory(id,advanced) {
  return {
    id,
    screen:{playClass:'memory-screen',resultClass:'memory-results',ownsRound:s=>s.playing || Boolean(s.round.finalBoard)},
    create() {
      const ui = memoryBattleUI();
      return {reset:ui.reset,render(root,s,send,now,open,controls) {
        if (s.playing || s.round.finalBoard) ui.render(root,s,send,now,controls);
        else memoryResult(root,s.round);
      }};
    },
    setup:memorySettings,settingsView:{render:memorySettings,tabs:['基本','詳細'],key:s=>s.memorySettings},
    renderRules(body,tab,select) {
      if (advanced) {
        const nav = el('div','action-row rule-tabs');
        ['基本ルール','特殊効果'].forEach((label,i)=>nav.append(button(label,()=>select(i),i===tab?'selected control':'control')));
        body.append(nav);
      }
      if (advanced && tab === 1) memoryBonusRules(body);
      else memoryRules(body,advanced);
    },
    history:memoryHistoryHandler,player:(entry,s)=>memoryPlayer(entry,s.round),
    artwork(root) {
      root.classList.add('memory-art');
      if (advanced) root.classList.add('advanced-memory-art');
      root.append(el('b','memory-art-card','50'),el('b','memory-art-card','50'),el('b','memory-art-trap','罠'));
    },
    operations:{memoryCard:{independent:true,closedCode:'memoryClosed'}},
    earlyResultSound:(r,old)=>r.finalBoard && !old.finalBoard ? r.specialWin ? 'specialWin' : 'finish' : undefined,
    resultSound:(r,old)=>old.finalBoard ? undefined : r.outcome?.draw ? 'draw' : 'finish',
    publicSound:memoryCue,
  };
}

export const memory = registerMemory(MEMORY_BATTLE,false);
export const advancedMemory = registerMemory(ADVANCED_MEMORY_BATTLE,true);
