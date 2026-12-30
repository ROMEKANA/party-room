import {TIER} from '../../games.js';
import {button,el} from '../../core/dom.js';
import {tierHistoryHandler} from './tier-history.js';
import {automatic,tierHistoryPanel,tierPanels,tierRules,tierSettings} from './panels.js';
import {fit} from './board.js';
import {tierUI} from './screen.js';

function showParent(entry,{round}) {
  if (entry.id === round.parent) entry.roles.push('親');
  return entry;
}

export const tier = {
  id:TIER,create:tierUI,screen:{roomBoard:true},
  autoPanel:automatic,panels:tierPanels,renderRules:tierRules,
  fitHistory:fit,history:tierHistoryHandler,historyPanel:tierHistoryPanel,
  setup(root,s,send) {
    const grid = el('div','setup-columns');
    const columns = [el('section','setup-fields'),el('section','setup-fields')];
    columns.forEach((column,index)=>tierSettings(column,s,index,null,patch=>send('settings',{settings:patch})));
    grid.append(...columns);
    root.append(grid);
  },
  settingsView:{key:s=>[s.settings,s.round?.phase,s.players.map(p=>[p.id,p.participation])],
    render(root,s,send,ignored,open,{tab,selectTab}) {
      tierSettings(root,s,tab,selectTab,patch=>send('settings',{settings:patch}),()=>open('resetHistory'));
    }},
  player(entry,s) {
    showParent(entry,s);
    if (entry.id === s.round.turn) entry.roles.push('手番');
    return entry;
  },
  playerOnResult:showParent,
  confirmText(kind,s) {
    const r = s.round;
    if (kind==='leave' && r?.mode===4 && r.phase!=='result' && !r.final &&
        !s.players.find(p=>p.id===s.me)?.spectator) return '退出するとこの対戦は途中終了します。退出しますか？';
  },
  artwork(root) {
    root.classList.add('tier-art');
    for (const rank of ['S','A','B','C','D']) root.append(el('b','',rank));
  },
  operations:Object.fromEntries([
    ...['propose','place','select'].map(type=>[type,{sound:'place'}]),
    ...['word','editWord','vote','submit','topic','reroll'].map(type=>[type,{sound:'confirm'}]),
  ]),
  publicSound(r,old) {
    if (r.phase === old.phase) return;
    if (r.phase === 'turnResult') return r.feedback.correct ? 'score' : 'miss';
    if (r.phase === 'attemptResult') return 'miss';
    if (r.mode !== 4 && ['placement','oral'].includes(r.phase) && old.phase === 'input') return 'reveal';
  },
};
