import {HINT_GAME} from '../../games.js';
import {hintHistoryHandler,hintPlayer,hintRules,hintScore,hintSettings,hintUI,renderHintTopic} from './hint-game.js';
import {button,el} from '../../core/dom.js';

export const hint = {
  id:HINT_GAME,screen:{playClass:'hint-screen',resultClass:'hint-screen',ownsRound:true},
  create:hintUI,resultButton:'続ける',recoverSeat:true,
  setup(root,state,send) {
    root.prepend(hintScore(state.hintScore));
    hintSettings(root,state,send);
  },
  settingsView:{render:hintSettings,key:s=>[s.hintSettings,s.players]},
  renderRules:hintRules,history:hintHistoryHandler,player:(entry,s)=>hintPlayer(entry,s.round),
  artwork(root) {
    root.classList.add('hint-art');
    root.append(el('i'),el('i'),el('i'));
  },
  autoPanel(s) {return s.round?.phase === 'topic' && s.round.candidate ? {kind:'hintTopic'} : null;},
  panels:{
    hintTopic:{title:'お題を決める',preserveTopic:true,render({body,r,topicAct,drafts,focused}) {
      const input = renderHintTopic(body,r,topicAct,drafts.get(r.id) ?? '',value=>drafts.set(r.id,value));
      if (focused) input.focus({preventScroll:true});
    }},
    hintPass:{title:'回答をパス',render({text,actions,close,active,done}) {
      text('このラウンドの回答をパスしますか？');
      actions(button('キャンセル',close),button('パスする',()=>{
        if (active.data.canPass()) done('hintPass',{turn:active.data.turn});
        else close();
      },'primary'));
    }},
  },
  operations:{hintSubmit:{independent:true,closedCode:'hintClosed'},hintAnswer:{independent:true,closedCode:'hintClosed'}},
  publicSound:(r,old)=>r.phase === 'answer' && old.phase === 'review' ? 'reveal' : undefined,
};
