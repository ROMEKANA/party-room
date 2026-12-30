import {CIRCLE} from '../../games.js';
import {CIRCLE_RULES,circleSettings,circlePlay,circleHistoryHandler} from './circle.js';
import {el} from '../../core/dom.js';

function showParent(entry,{round}) {
  if (round.players?.[round.parent]?.name === entry.id) entry.roles.push('親');
  return entry;
}

export const circle = {
  id:CIRCLE,screen:{playClass:'circle-screen',resultClass:'circle-screen',frameDuringPlay:true},
  create:()=>({render:(root,s,send)=>circlePlay(root,s.round,send,s.me === s.host)}),
  setup:circleSettings,settingsView:{render:circleSettings,noDone:true},
  rules:CIRCLE_RULES,history:circleHistoryHandler,
  player(entry,s) {
    showParent(entry,s);
    if (s.round.players?.[s.round.turn]?.name === entry.id) entry.roles.push('手番');
    return entry;
  },
  playerOnResult:showParent,
  artwork(root) {
    root.classList.add('circle-art');
    root.append(el('b','circle','○'),el('b','cross','×'));
  },
  operations:Object.fromEntries(['place','lose','bid','pass'].map(type=>[type,{sound:'confirm'}])),
  menu:s=>s.round ? [['≡ テーブルの記録','circleLog']] : [],
  panels:{circleLog:{title:'テーブルの記録',render({body,r}) {
    const list = el('ol','circle-log');
    for (const event of [...r.log].reverse()) list.append(el('li','',event));
    body.append(list);
  }}},
  publicSound(r,old) {
    if (r.round !== old.round) return 'start';
    if (r.outcome && !old.outcome) return r.outcome === 'success' ? 'score' : 'miss';
    if (r.flipped > old.flipped || r.phase === 'reveal' && old.phase !== 'reveal') return 'reveal';
  },
};
