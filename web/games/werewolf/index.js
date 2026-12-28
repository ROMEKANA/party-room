import {readStorage,writeStorage} from '../../storage.js';
import {WEREWOLF} from '../../games.js';
import {WOLF_GUIDE} from './werewolf-guide.js';
import {werewolfUI,wolfDetails,wolfHistoryHandler,wolfPlayer,wolfSettingsPanel,wolfTabs} from './werewolf.js';
import {button,el} from '../../core/dom.js';

const recoveryPrefix = 'party-room-wolf-recovery:';
function storedSeat(name) {
  try {return JSON.parse(readStorage('localStorage',recoveryPrefix+name));}
  catch {return null;}
}
const recovery = {
  key:name=>storedSeat(name)?.key,
  remember(state,data,token) {
    if (state.round && !state.round.participant) return;
    const round = state.round?.id ?? null;
    if (data.wolfRecovery || storedSeat(state.me)?.round!==round) {
      writeStorage('localStorage',recoveryPrefix+state.me,JSON.stringify({round,key:data.wolfRecovery ?? token}));
    }
  },
};

function reset(kind,title,description) {
  return {title,stable:true,render({text,actions,act,open,selectTab}) {
    const back = ()=>{open('settings');selectTab(1);};
    text(description);
    actions(button('キャンセル',back),button('消去する',async()=>{
      if (await act(kind)) back();
    },'control danger'));
  }};
}

export const werewolf = {
  id:WEREWOLF,create:werewolfUI,recovery,
  screen:{playClass:'wolf-screen',resultClass:'wolf-screen',ownsRound:true,ownsSetup:true},
  appearance(root,s) {
    root.classList.toggle('wolf-game',Boolean(s));
    root.classList.toggle('wolf-night',s?.round?.phase === 'night');
  },
  settingsView:{
    tabs:['基本','詳細'],renderTabs:(tab,select)=>wolfTabs(['基本','詳細'],tab,select),noDone:true,key:s=>s.wolfSettings,
    render(body,s,send,tab,open) {
      if (tab === 1) wolfDetails(body,s,send,open);
      else wolfSettingsPanel(body,s,send,0);
    },
  },
  renderRules(body,tab,select) {
    body.append(wolfTabs(WOLF_GUIDE.map(([label])=>label),tab,select));
    const list = el('dl','wolf-guide');
    for (const [name,description] of WOLF_GUIDE[tab][1]) list.append(el('dt','',name),el('dd','',description));
    body.append(list);
  },
  history:wolfHistoryHandler,
  player(entry,s) {
    const shown = wolfPlayer(entry,s.round);
    return shown.dead ? {...shown,roles:[...entry.roles,'死亡']} : shown;
  },
  artwork(root) {
    root.classList.add('wolf-art');
    const icon = el('img');
    icon.src = './player-wolf.png';
    icon.alt = '';
    root.append(icon);
  },
  historyReset:{
    duringPlay:false,
    message:'人狼ゲームの履歴と累積得点をすべて消去しますか？',
    lobbyMessage:'すべてのゲームの履歴と人狼ゲームの累積得点を消去しますか？',
  },
  panels:{
    resetWolfHistory:reset('resetWolfHistory','人狼の履歴を消去','人狼ゲームの履歴と全プレイヤーの累積得点を消去しますか？'),
    resetWolfPoints:reset('resetWolfPoints','人狼の累積得点を消去','全プレイヤーの人狼ゲームの累積得点を消去しますか？ 対戦履歴は残ります。'),
    wolfEndDiscussion:{title:'議論を終了',stable:true,
      valid:(panel,r)=>r?.phase === 'discussion' && r.clock.turn === panel.data.turn,
      render({text,actions,close,done,active}) {
        text('議論を終了して次のフェーズへ進みますか？');
        actions(button('キャンセル',close),button('議論終了',
          ()=>done('wolfDiscussion',{phase:'discussion',turn:active.data.turn,operation:'end'}),'primary'));
      }},
  },
  publicSound(r,old) {
    if (r.phase === 'discussion' && old.phase !== r.phase) return 'day';
    if (r.phase === 'night' && (old.phase !== r.phase || old.night !== r.night)) return 'night';
    if (r.phase === 'voteResult' && old.phase !== r.phase) return r.voteResult?.executed ? 'hit' : 'reveal';
    if (r.phase === 'vote' && old.phase !== r.phase) return 'ready';
  },
};
