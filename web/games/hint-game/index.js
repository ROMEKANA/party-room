import {HINT_TOPIC_MAX_LENGTH,hintText} from '../../../shared/games/hint-game/hint-rules.js';
import {HINT_GAME} from '../../games.js';
import {hintHistoryHandler,hintPlayer,hintRules,hintScore,hintSettings,hintUI} from './hint-game.js';
import {button,el} from '../../core/dom.js';

const showRoles = (entry,{round})=>hintPlayer(entry,round);

export const hint = {
  id:HINT_GAME,screen:{playClass:'hint-screen',resultClass:'hint-screen',ownsRound:true},
  create:hintUI,resultButton:'続ける',recoverSeat:true,
  setup(root,state,send) {
    root.prepend(hintScore(state.hintScore));
    hintSettings(root,state,send);
  },
  settingsView:{render:hintSettings,key:s=>[s.hintSettings,s.players]},
  renderRules:hintRules,history:hintHistoryHandler,player:showRoles,playerOnResult:showRoles,
  artwork(root) {
    root.classList.add('hint-art');
    root.append(el('i'),el('i'),el('i'));
  },
  autoPanel(s) {return s.round?.phase === 'topic' && s.round.candidate ? {kind:'hintTopic'} : null;},
  panels:{
    hintTopic:{topicPicker:send=>({
      fields:[{key:'text',label:'お題',limit:HINT_TOPIC_MAX_LENGTH}],
      truncate:true,
      validateCustom:values=>hintText(values.text,HINT_TOPIC_MAX_LENGTH) ? values : null,
      onReroll:()=>send('hintReroll'),
      onConfirmRandom:()=>send('hintTopic',{source:'random'}),
      onConfirmCustom:({text})=>send('hintTopic',{source:'custom',text}),
    })},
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
