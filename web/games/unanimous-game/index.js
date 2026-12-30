import {readStorage,writeStorage} from '../../storage.js';
import {el} from '../../core/dom.js';
import {UNANIMOUS_GAME} from '../../../shared/games/unanimous-game/settings.js';
import {answering,createScreen,history,renderSettings,topicPicker,scoreLine} from './screen.js';

const seatPrefix = 'party-room-unanimous-recovery:';
function storedSeat(name) {
  try {return JSON.parse(readStorage('localStorage',seatPrefix+name));}
  catch {return null;}
}
const recovery = {
  key:name=>storedSeat(name)?.key,
  remember(state,data,token) {
    if (!state.round?.participant) return;
    const round = state.round.id;
    if (data.unanimousRecovery || storedSeat(state.me)?.round !== round) {
      writeStorage('localStorage',seatPrefix+state.me,JSON.stringify({round,key:data.unanimousRecovery ?? token}));
    }
  },
};

let lastNotice = -Infinity;
function showTopicSetter(entry,{round}) {
  if (entry.id === round.topicSetter) entry.roles.push('お題決定者');
  return entry;
}

export const unanimous = {
  id:UNANIMOUS_GAME,create:createScreen,screen:{playClass:'unanimous-screen',ownsRound:true},
  recovery,resultButton:'続ける',
  setup(root,state,send) {
    root.append(scoreLine(state.unanimousScore));
    renderSettings(root,state,send);
    if (state.unanimousInterrupted) root.append(el('p','deck-message','プレイヤーが2人未満になったため、ラウンドを終了しました。'));
  },
  settingsView:{render:renderSettings,tabs:['基本','詳細'],detailFromMenu:true,
    key:s=>[s.unanimousSettings,s.unanimousHasPrevious,s.players.map(p=>[p.id,p.participation])]},
  artwork(root) {
    const image = el('img','unanimous-art');
    image.alt = '';
    image.src = '/games/unanimous-game/cover.png';
    root.append(image);
  },
  rules:[
    ['全員一致モード','全員が同じ回答になるように答えます。'],
    ['バラバラモード','全員の回答が互いに違うように答えます。'],
    ['遊び方','2〜10人で遊べます。お題決定者が候補から選ぶか、自分でお題を作ります。お題決定者も含め、全員が相談せずに1〜60文字で答えます。受付終了後、お題決定者が「？」のカードを好きな順にめくります。「まとめて公開」で残りを同時にめくれます。'],
    ['判定','すべてめくると、お題決定者が「成功」か「失敗」を選べます。正式退出時は対戦中のホストが公開と判定を引き継ぎます。表記揺れや未回答をどう扱うかも、お題決定者が判断します。'],
    ['時間切れ','回答は初期設定で60秒です。時間切れ時は入力済みの有効な回答が自動で送信されます。通信猶予までに届かない人は「未回答」になります。制限なしも選べます。'],
    ['次のラウンド','お題決定者はプレイヤー順で交代します。成功率や連続成功はロビーに戻るまで引き継ぎ、各ラウンドは対戦履歴から確認できます。'],
  ],
  history,
  player:showTopicSetter,playerOnResult:showTopicSetter,
  autoPanel:s=>s.round?.phase === 'topic' && s.round.candidate ? {kind:'unanimousTopic'} : null,
  panels:{unanimousTopic:{topicPicker}},
  operations:{
    unanimousReroll:{sound:'select'},
    unanimousReveal:{independent:true},
    unanimousAnswer:{independent:true,closedCode:'unanimousClosed',sound:'confirm',
      isCurrent:(_fields,_base,round)=>round.phase !== 'judge' && round.phase !== 'result'},
  },
  resultSound:r=>r.outcome.success ? 'finish' : 'miss',
  publicSound(r,old,state) {
    if (r.phase === 'judge' && r.revealed?.some(id=>!old.revealed?.includes(id))) return 'reveal';
    if (answering(r.phase) && old.phase === 'topic') return 'ready';
    if (r.topicSetter !== old.topicSetter) return 'open';
    if (!answering(r.phase) || !answering(old.phase)) return;
    const now = performance.now();
    if (now - lastNotice >= 500 && r.done.some(id=>id !== state.me && !old.done.includes(id))) {
      lastNotice = now;
      return 'place';
    }
  },
};
