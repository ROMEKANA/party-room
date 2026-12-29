import {button,el} from '../../core/dom.js';
import {renderSettingRows} from '../../components/settings.js';
import {historyParticipants} from '../../history-display.js';
import {trackComposition} from '../../text-input.js';
import {timedTurnUI} from '../../timed-turn.js';
import {ANSWER_LIMIT,QUIZ_FIELDS,TOPIC_LIMIT,answering,quizText} from '../../../shared/games/personal-quiz/settings.js';

export function renderSettings(root,state,send) {
  const ids = state.players.filter(p=>p.participation === 'player').map(p=>p.id);
  const block = el('section','setup-fields quiz-settings');
  block.append(el('h2','setup-heading','基本設定'));
  renderSettingRows(block,QUIZ_FIELDS,{
    group:'basic',context:{ids},
    read:()=>({values:state.quizSettings,host:state.me === state.host,playing:state.playing}),
    send:settings=>send('settings',{settings}),
  });
  root.append(block);
}

export function topicPicker(send) {
  return {
    fields:[{key:'text',label:'お題',limit:TOPIC_LIMIT}],
    validateCustom:({text})=>{
      const value = quizText(text,TOPIC_LIMIT);
      return value ? {text:value} : null;
    },
    onReroll:()=>send('quizReroll'),
    onConfirmRandom:()=>send('quizTopic',{source:'random'}),
    onConfirmCustom:({text})=>send('quizTopic',{source:'custom',text}),
  };
}

function answerEntry(onSubmit) {
  const form = el('form','quiz-entry');
  form.dataset.keyboardGroup = '';
  const input = el('input');
  input.type = 'text';
  input.autocomplete = 'off';
  input.placeholder = '回答を入力';
  input.setAttribute('aria-label','回答を入力（20文字まで）');
  input.dataset.keyboardField = '';
  const submit = el('button','primary','回答確定');
  submit.type = 'submit';
  submit.dataset.keyboardSubmit = '';
  const composition = trackComposition(input,update);
  const value = ()=>quizText(input.value,ANSWER_LIMIT);
  function update() {submit.disabled = input.readOnly || composition.isComposing() || !value();}
  input.addEventListener('input',update);
  form.onsubmit = event=>{
    event.preventDefault();
    if (!submit.disabled && !composition.blocksSubmit()) onSubmit(value());
  };
  form.append(input,submit);
  return {form,input,value,setOpen(open) {
    input.readOnly = !open;
    update();
  }};
}

function cards(root,round,choose) {
  const parent = round.answers.find(answer=>answer.id === round.parent);
  const own = el('article','quiz-card quiz-parent');
  own.append(el('h3','quiz-author','親・'+parent.id+'の回答'),el('p','quiz-answer',parent.text));
  const grid = el('div','quiz-cards');
  const predictions = round.answers.filter(answer=>answer.id !== parent.id);
  grid.classList.toggle('quiz-many',predictions.length > 6);
  for (const answer of predictions) {
    const {id,text,correct} = answer;
    const card = el('article','quiz-card');
    if (typeof correct === 'boolean') card.dataset.verdict = correct ? 'correct' : 'incorrect';
    card.append(el('h3','quiz-author',id),el('p','quiz-answer',text));
    if (choose) {
      const verdicts = el('div','quiz-verdicts');
      for (const [label,value] of [['正解',true],['不正解',false]]) {
        const select = button(label,()=>choose(id,value));
        select.setAttribute('aria-label',id+'の回答を'+label+'にする');
        select.setAttribute('aria-pressed',String(correct === value));
        select.dataset.choice = value ? 'correct' : 'incorrect';
        verdicts.append(select);
      }
      card.append(verdicts);
    } else if (typeof correct === 'boolean') {
      card.append(el('strong','quiz-verdict',correct ? '○ 正解 +1点' : '× 不正解 +0点'));
    }
    grid.append(card);
  }
  root.append(own,grid);
  return grid;
}

export function createScreen() {
  let round,stageKey,nodes;
  function reset() {
    nodes?.timer?.dispose();
    if (nodes?.entry) nodes.entry.input.value = '';
    round = stageKey = nodes = null;
  }

  async function submit(current,send,text,automatic) {
    if (current !== nodes || current.sending || !text || !answering(round.phase)) return;
    if (!automatic && !current.timer.isOpen()) return;
    current.sending = true;
    current.entry.setOpen(false);
    const accepted = await send('quizAnswer',{turn:round.turn,text,automatic},round);
    if (current !== nodes) return;
    if (accepted) {
      current.entry.input.value = current.deadlineText = '';
      return;
    }
    current.sending = false;
    if (!automatic && current.deadlineText) void submit(current,send,current.deadlineText,true);
    else current.entry.setOpen(current.timer.isOpen());
  }

  function mount(root,r,takingAnswers,waiting,send,serverNow) {
    root.replaceChildren();
    const heading = el('strong','quiz-round','ラウンド '+r.number);
    const content = el('div','game-fill quiz-content');
    content.dataset.keyboardContent = '';
    const footer = el('div','game-footer quiz-footer');
    root.append(heading,content,footer);
    const current = nodes = {content,footer};
    if (!takingAnswers) return;
    const timerPlace = el('div','quiz-timer');
    heading.after(timerPlace);
    if (r.respondent && !waiting) {
      current.entry = answerEntry(text=>submit(current,send,text,false));
    }
    current.timer = timedTurnUI(timerPlace,{serverNow,onOpenChange:open=>{
      if (!current.entry) return;
      if (!open && round.endsAt !== null && serverNow() >= round.endsAt && current.deadlineText === undefined) {
        // Read the actual field even during composition, before locking it for the deadline.
        current.deadlineText = current.entry.value();
        void submit(current,send,current.deadlineText,true);
      }
      current.entry.setOpen(open && !current.sending);
    }});
  }

  function renderAnswers(state,waiting) {
    const {content,entry,timer} = nodes;
    const prompt = waiting ? '回答を確定しました。みんなの回答を待っています。'
      : round.respondent ? (state.me === round.parent ? 'あなた自身の回答を入力してください' : round.parent+'さんの回答を予想してください')
        : state.me === round.setter && !round.departed.includes(state.me) ? 'このラウンドのお題決定者は回答に参加しません。'
          : 'みんなの回答を待っています。';
    if (!nodes.topic) {
      nodes.topic = el('h2','quiz-topic',round.topic);
      nodes.cue = el('p','quiz-cue');
      nodes.counter = el('p','quiz-cue');
      content.append(nodes.topic,nodes.cue,...(entry ? [entry.form] : [nodes.counter]));
    }
    nodes.cue.textContent = prompt;
    nodes.counter.textContent = round.done.length+' / '+round.total+'人が確定';
    timer.update(round,{title:'回答'});
  }

  function renderJudgment(state,send,partyActions) {
    const {content,footer} = nodes;
    const r = round;
    const canJudge = r.phase === 'judge' && r.judgeId === state.me;
    const key = JSON.stringify([r.answers,r.judgeId]);
    if (nodes.cardKey !== key) {
      const scroll = nodes.grid?.scrollTop ?? 0;
      const focused = [...content.querySelectorAll('button')].indexOf(document.activeElement);
      content.classList.add('quiz-reveal');
      content.replaceChildren(el('h2','quiz-topic',r.topic));
      nodes.grid = cards(content,r,canJudge ? (player,correct)=>send('quizVerdict',{player,correct},round) : null);
      nodes.grid.scrollTop = scroll;
      if (focused >= 0) content.querySelectorAll('button')[focused]?.focus({preventScroll:true});
      nodes.cardKey = key;
    }
    if (r.phase === 'result') {
      const next = state.quizNext;
      const notice = next ? '次の予定  親 '+next.parent+'／お題決定者 '+next.setter : '次のラウンドにはプレイヤーが3人以上必要です。';
      footer.replaceChildren(el('p','quiz-cue',notice),partyActions(state,send) ??
        el('p','quiz-cue','ホストの操作を待っています。'));
      return;
    }
    if (canJudge) {
      const count = r.answers.filter(a=>typeof a.correct === 'boolean').length;
      const confirm = button('判定確定',()=>send('quizFinish',{},round),'primary');
      confirm.disabled = count !== r.answers.length-1;
      const status = (r.judgeId === r.parent ? '' : r.judgeId+'さんが判定を代行します。 ') +
        count+' / '+(r.answers.length-1)+'件を判定';
      footer.replaceChildren(el('p','quiz-cue',status),confirm);
    } else {
      const status = !r.judgeId ? 'ホストをラウンド参加者に譲渡すると判定を続けられます。'
        : r.judgeId === r.parent ? r.parent+'さんが正誤を判定しています'
          : r.judgeId+'さんが正誤判定を代行しています';
      footer.replaceChildren(el('p','quiz-cue',status));
    }
  }

  return {reset,dispose:reset,render(root,state,send,serverNow,open,partyActions) {
    const r = state.round;
    const takingAnswers = answering(r.phase);
    const waiting = r.respondent && r.done?.includes(state.me);
    const nextStage = JSON.stringify([r.id,takingAnswers ? 'answer' : r.phase,r.respondent,waiting]);
    if (nextStage !== stageKey) {
      reset();
      stageKey = nextStage;
      mount(root,r,takingAnswers,waiting,send,serverNow);
    }
    round = r;
    if (r.phase === 'topic') {
      const prompt = !r.topicOperator ? 'ホストをラウンド参加者に譲渡するとお題を選べます。'
        : r.topicOperator === state.me
          ? r.parent+'さんについてのお題を決めてください'
          : r.topicOperator+'さんがお題を'+(r.topicOperator === r.setter ? '決めています' : '代わりに決めています');
      nodes.content.replaceChildren(el('p','quiz-cue',prompt));
    } else if (takingAnswers) renderAnswers(state,waiting);
    else renderJudgment(state,send,partyActions);
  }};
}

export const history = {
  list:r=>({topic:r.topic,meta:'親 '+r.parent+'・正解 '+r.correct+' / '+r.total+'人'}),
  detail(body,record,{me}) {
    historyParticipants(body,record.roster.map(player=>({...player,roles:[
      player.role === 'parent' ? '親' : player.role === 'setter' ? 'お題決定者' : '',
    ].filter(Boolean)})),{me});
    const section = el('section','quiz-history');
    section.append(el('p','quiz-round','ラウンド '+record.number),el('h3','quiz-topic',record.topic));
    cards(section,record);
    body.append(section);
  },
};
