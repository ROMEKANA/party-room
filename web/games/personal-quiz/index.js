import {readStorage,writeStorage} from '../../storage.js';
import {el} from '../../core/dom.js';
import {PERSONAL_QUIZ,answering} from '../../../shared/games/personal-quiz/settings.js';
import {createScreen,history,renderSettings,topicPicker} from './screen.js';

const seatPrefix = 'party-room-quiz-recovery:';
function storedSeat(name) {
  try {return JSON.parse(readStorage('localStorage',seatPrefix+name));}
  catch {return null;}
}
const recovery = {
  key:name=>storedSeat(name)?.key,
  remember(state,data,token) {
    if (!state.playing || !state.roundPlayers?.some(p=>p.id === state.me) || state.round.departed.includes(state.me)) return;
    const round = state.round.id;
    if (data.quizRecovery || storedSeat(state.me)?.round !== round) {
      writeStorage('localStorage',seatPrefix+state.me,JSON.stringify({round,key:data.quizRecovery ?? token}));
    }
  },
};

function showScore(entry,{quizScores}) {
  if (entry.participation !== 'player') return entry;
  const score = quizScores && Object.hasOwn(quizScores,entry.id) ? quizScores[entry.id] : 0;
  entry.score = score+'点';
  entry.scoreLabel = entry.score;
  return entry;
}

function showScoreAndRoles(entry,state) {
  showScore(entry,state);
  if (entry.participation !== 'player' || state.round.departed?.includes(entry.id)) return entry;
  if (entry.id === state.round.parent) entry.roles.push('親');
  if (entry.id === state.round.setter) entry.roles.push('お題決定者');
  return entry;
}

export const personalQuiz = {
  id:PERSONAL_QUIZ,create:createScreen,screen:{playClass:'quiz-screen',ownsRound:true},
  resultButton:'続ける',recovery,
  setup:renderSettings,
  settingsView:{render:renderSettings,key:s=>[s.quizSettings,s.players.map(p=>[p.id,p.participation])]},
  artwork(root) {root.append(el('span','quiz-art','？'));},
  rules:[
    ['遊び方','3〜10人で遊べます。親とお題決定者は別の人です。お題決定者は100問の候補から選ぶか、自由にお題を入力できます。'],
    ['回答','親は自分の回答を、ほかの回答者は親の回答の予想を20文字以内で入力します。お題決定者も初期設定では予想に参加します。全員分を一斉公開します。'],
    ['時間切れ','回答は初期設定で60秒です。時間切れ時は入力中の有効な回答が自動で送信されます。届かなかった回答は空欄のまま公開します。制限なしも選べます。'],
    ['判定と得点','親が空欄も含めて予想を一つずつ判定します。正解した人に1点が入り、親には得点が入りません。各ラウンドの結果を対戦履歴から確認できます。'],
    ['役割交代','通常はプレイヤー順で交代し、親の次の人がお題決定者です。ホストは次の役割を指名できます。累計はロビーに戻るまで引き継ぎます。'],
  ],
  history,
  player:showScoreAndRoles,playerOnResult:showScoreAndRoles,playerOutsideRound:showScore,
  autoPanel:s=>s.round?.phase === 'topic' && s.round.candidate ? {kind:'quizTopic'} : null,
  panels:{quizTopic:{topicPicker,title:r=>r.parent+'さんについてのお題を決めてください'}},
  operations:{
    quizReroll:{sound:'select'},
    quizTopic:{sound:'confirm'},
    quizAnswer:{independent:true,closedCode:'quizClosed',sound:'confirm'},
  },
  resultSound:()=>'finish',
  publicSound(r,old) {
    if (r.phase === 'judge' && answering(old.phase)) return 'reveal';
    if (answering(r.phase) && old.phase === 'topic') return 'ready';
  },
};
