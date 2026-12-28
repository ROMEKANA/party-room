import {el} from '../../core/dom.js';
import {NUMBER_WAVELENGTH} from '../../../shared/games/number-wavelength/settings.js';
import {createScreen,history,renderRevealPanel,renderSettings,renderTopicPanel,scoreLine,
  updateTopicPanel,validRevealPanel} from './screen.js';

export const numberWavelength = {
  id:NUMBER_WAVELENGTH,create:createScreen,
  screen:{playClass:'wavelength-screen',ownsRound:true},
  resultButton:'続ける',
  setup(root,state,send) {
    root.append(scoreLine(state.wavelengthScore));
    renderSettings(root,state,send);
  },
  settingsView:{render:renderSettings,key:s=>[s.wavelengthSettings,s.wavelengthHasPrevious,s.players.map(p=>[p.id,p.participation])]},
  artwork(root) {
    const art = el('span','wavelength-art');
    for (const value of [12,35,90]) art.append(el('span','',value));
    root.append(art);
  },
  rules:[
    ['遊び方','2〜10人で協力して、配られた1〜100の数字を小さい順に1枚ずつ公開します。手番はなく、同じ人が続けて出せます。数字を直接伝えることは禁止です。'],
    ['お題モード','お題と両端の尺度に沿って、自分のカードに20文字以内の回答を付けます。全員の確定後に回答を一斉公開します。公開順は相談できます。未回答のカードはライフを1減らし、公開できません。'],
    ['テレパシーモード','お題や回答なしで始めます。会話や合図、経過時間と数字を対応させる取り決めは禁止です。'],
    ['公開とライフ','直前に公開された数字より小さいカードを出すか、公開時間が切れるとライフが1減ります。時間切れでも手札は残ります。公開できるカードを1枚以上出し、すべて出し終えたときにライフが1以上ならクリアです。'],
    ['ライフ方式','チャレンジはライフが0になった時点でゲームオーバーです。エンドレスは0以下でも、公開できるカードをすべて出すまで続きます。'],
  ],
  history,
  player(entry,state) {
    if (entry.id === state.round.setter && state.playing) entry.roles.push('お題決定者');
    return entry;
  },
  autoPanel:s=>s.round?.phase === 'topic' && s.round.candidate ? {kind:'wavelengthTopic'} : null,
  panels:{
    wavelengthTopic:{title:'お題を決める',preserveTopic:true,updateTopic:updateTopicPanel,render:renderTopicPanel},
    wavelengthConfirm:{title:'カードの公開',stable:true,valid:validRevealPanel,render:renderRevealPanel},
  },
  operations:{
    wavelengthReroll:{sound:'select'},
    wavelengthTopic:{sound:'confirm'},
    wavelengthAnswer:{independent:true,closedCode:'wavelengthClosed',sound:'confirm'},
    wavelengthReveal:{independent:true,closedCode:'wavelengthClosed'},
  },
  resultSound:r=>r.success ? 'finish' : 'miss',
  publicSound(r,old) {
    if (r.phase === 'answer' && old.phase === 'topic') return 'ready';
    if (r.phase === 'reveal' && old.phase !== 'reveal') return 'reveal';
    if (r.phase !== 'reveal') return;
    if (r.timeouts > old.timeouts) return 'miss';
    if (r.revealed.length > old.revealed.length) {
      const card = r.cards.find(item=>item.id === r.revealed.at(-1));
      return card.mistake ? 'miss' : 'reveal';
    }
  },
};
