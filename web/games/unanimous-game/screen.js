import {button,el} from '../../core/dom.js';
import {renderSettingRows} from '../../components/settings.js';
import {historyCount,historyParticipants} from '../../history-display.js';
import {playSound,PUBLIC_SOUND} from '../../sound.js';
import {trackComposition} from '../../text-input.js';
import {timedTurnUI} from '../../timed-turn.js';
import {MODE_LABELS,roundText,TEXT_LIMIT,UNANIMOUS_FIELDS} from '../../../shared/games/unanimous-game/settings.js';

export const answering = phase=>['prepare','select','closing'].includes(phase);
const outcomeText = success=>success ? '成功' : '失敗';
const goalText = mode=>mode === 'match' ? 'みんなと同じ回答を目指そう' : '一人ひとり違う回答を目指そう';

export function renderSettings(root,state,send,tab = null) {
  const ids = state.players.filter(p=>p.participation === 'player').map(p=>p.id);
  const block = tab === null ? el('section','setup-fields unanimous-settings') : root;
  if (tab === null) block.append(el('h2','setup-heading','基本設定'));
  const fields = state.unanimousHasPrevious ? UNANIMOUS_FIELDS.map(field=>field.key === 'setter'
    ? {...field,label:'次のお題決定者',nullLabel:'順番どおり'} : field) : UNANIMOUS_FIELDS;
  renderSettingRows(block,fields,{
    group:tab === 1 ? 'detail' : 'basic',context:{ids},
    read:()=>({values:state.unanimousSettings,host:state.me === state.host,playing:state.playing}),
    send:settings=>send('settings',{settings}),
  });
  if (tab === null) root.append(block);
}

export function scoreLine({successes,total,streak}) {
  const line = el('div','unanimous-score');
  const rate = total ? Math.round(successes / total * 100)+'%' : '—';
  line.append(el('span','','成功率 '+rate),el('span','','成功 '+successes+'/'+total+'回'),el('span','','連続成功 '+streak+'回'));
  return line;
}

function textEntry({label,caption = '確定',multiline = false,initial = '',onInput,onSubmit}) {
  const form = el('form','unanimous-entry');
  const input = el(multiline ? 'textarea' : 'input');
  if (multiline) input.rows = 2;
  else input.type = 'text';
  input.autocomplete = 'off';
  input.setAttribute('aria-label',label);
  input.placeholder = label;
  input.value = initial;
  const submit = el('button','primary',caption);
  submit.type = 'submit';
  form.dataset.keyboardGroup = '';
  input.dataset.keyboardField = '';
  submit.dataset.keyboardSubmit = '';
  const composition = trackComposition(input,update);
  const settled = ()=>composition.isComposing() ? '' : roundText(input.value,{multiline});
  function update() {submit.disabled = input.readOnly || !settled();}
  input.addEventListener('input',()=>{onInput?.(input.value); update();});
  form.onsubmit = event=>{
    event.preventDefault();
    if (!composition.blocksSubmit() && !submit.disabled) onSubmit(settled());
  };
  form.append(input,submit);
  update();
  return {form,input,settled,setOpen(open) {input.readOnly = !open; update();}};
}

export function topicPicker(send) {
  return {
    fields:[{key:'text',label:'お題',limit:TEXT_LIMIT}],
    validateCustom:({text})=>{
      const checked = roundText(text);
      return checked ? {text:checked} : null;
    },
    onReroll:()=>send('unanimousReroll'),
    onConfirmRandom:()=>send('unanimousTopic',{source:'random'}),
    onConfirmCustom:({text})=>send('unanimousTopic',{source:'custom',text}),
  };
}

function answerFace(answer) {
  const card = el('div','unanimous-card');
  card.classList.toggle('unanimous-blank',answer.text === null);
  card.append(el('strong','unanimous-answer',answer.text ?? '未回答'),el('small','unanimous-author',answer.id));
  return card;
}

function answerCards(answers) {
  const grid = el('div','unanimous-cards');
  grid.classList.toggle('unanimous-many',answers.length > 6);
  grid.append(...answers.map(answerFace));
  return grid;
}

function revealCards(r,onReveal) {
  const grid = el('div','unanimous-cards');
  grid.classList.toggle('unanimous-many',r.answers.length > 6);
  grid.style.setProperty('--unanimous-flip',r.flipMs+'ms');
  const cards = r.answers.map(answer=>{
    const slot = el('div','unanimous-slot');
    const flipper = el('div','unanimous-flipper');
    const front = answerFace(answer);
    const back = el('div','unanimous-card unanimous-card-back');
    back.append(el('strong','unanimous-answer','？'),el('small','unanimous-author',answer.id));
    const trigger = button('',()=>onReveal(answer.id),'unanimous-card-trigger');
    trigger.setAttribute('aria-label',answer.id+'さんの回答をめくる');
    flipper.append(back,front);
    slot.append(flipper,trigger);
    grid.append(slot);
    return {id:answer.id,slot,flipper,front,back,trigger};
  });
  return {grid,update(revealed,canReveal,animate) {
    for (const card of cards) {
      const open = revealed.includes(card.id);
      const changed = card.open !== open;
      if (changed) {
        card.flipper.classList.toggle('unanimous-flip-animated',animate && card.open === false && open);
        card.slot.classList.toggle('unanimous-revealed',open);
        card.front.setAttribute('aria-hidden',String(!open));
        card.back.setAttribute('aria-hidden',String(open));
        card.open = open;
      }
      card.trigger.hidden = open || !canReveal;
    }
  }};
}

function confetti(root) {
  const layer = el('div','unanimous-confetti');
  layer.setAttribute('aria-hidden','true');
  for (let i=0;i<12;i++) {
    const piece = el('i');
    piece.style.setProperty('--angle',(i * 30)+'deg');
    piece.style.setProperty('--delay',(i % 3 * 35)+'ms');
    layer.append(piece);
  }
  root.append(layer);
  layer.addEventListener('animationend',event=>{if (event.target === layer) layer.remove();});
}

export function createScreen() {
  let round, nodes, stageKey, countdownRound;
  function reset() {
    nodes?.timer?.dispose();
    if (nodes?.entry) nodes.entry.input.value = '';
    if (nodes) nodes.deadlineText = '';
    round = nodes = stageKey = null;
  }
  function submit(current,send,text,automatic) {
    if (nodes !== current || current.pending || !text || !answering(round.phase)) return;
    if (!automatic && !current.timer.isOpen()) return;
    current.pending = true;
    current.entry.setOpen(false);
    send('unanimousAnswer',{turn:round.turn,text,automatic},round).then(accepted=>{
      if (nodes !== current) return;
      if (accepted) {
        current.entry.input.value = current.deadlineText = '';
        return;
      }
      current.pending = false;
      if (!automatic && current.deadlineText) submit(current,send,current.deadlineText,true);
      else current.entry.setOpen(current.timer.isOpen());
    });
  }
  return {reset,render(root,state,send,serverNow,open,partyActions,fresh) {
    const r = state.round;
    const judge = r.participant && state.me === (r.phase === 'judge' ? r.judge : r.topicSetter);
    const takingAnswers = answering(r.phase);
    const hasAnswer = r.done?.includes(state.me);
    const nextStage = JSON.stringify([r.id,takingAnswers ? 'answer' : r.phase,r.participant,hasAnswer]);
    const previous = round;
    if (nextStage !== stageKey) {
      reset();
      stageKey = nextStage;
      root.replaceChildren();
      const meta = el('div','unanimous-meta');
      const content = el('div','game-fill unanimous-center');
      content.dataset.keyboardContent = '';
      const footer = el('div','game-footer unanimous-footer');
      root.append(meta,content,footer);
      const current = nodes = {meta,content,footer};
      if (takingAnswers) {
        const timerPlace = el('div','unanimous-timer');
        root.prepend(timerPlace);
        if (r.participant && !hasAnswer) {
          current.entry = textEntry({label:'回答を入力',multiline:true,onSubmit:text=>submit(current,send,text,false)});
          footer.append(current.entry.form);
        }
        current.timer = timedTurnUI(timerPlace,{serverNow,onOpenChange:accepting=>{
          if (!current.entry) return;
          if (!accepting && round.endsAt !== null && serverNow() >= round.endsAt && current.deadlineText === undefined) {
            current.deadlineText = current.entry.settled();
            submit(current,send,current.deadlineText,true);
          }
          current.entry.setOpen(accepting && !current.pending);
        },onFrame:now=>{
          const cueAt = Math.max(round.startsAt,round.endsAt - 5000);
          if (round.id !== countdownRound && round.endsAt !== null && current.lastFrame < cueAt && now >= cueAt &&
              now < round.endsAt && now - current.lastFrame < 500) {
            countdownRound = round.id;
            playSound('select',false,PUBLIC_SOUND);
          }
          current.lastFrame = now;
        }});
      } else if (r.phase === 'judge' || r.phase === 'result') {
        const header = el('div','unanimous-result-heading');
        if (r.outcome) header.append(el('h2',r.outcome.success ? 'unanimous-success' : 'unanimous-failure',outcomeText(r.outcome.success)));
        header.append(el('p','unanimous-topic',r.topic));
        content.classList.add('unanimous-with-cards');
        content.append(header);
        if (r.phase === 'judge') {
          current.reveal = revealCards(r,player=>send('unanimousReveal',{player},round));
          content.append(current.reveal.grid);
        } else content.append(answerCards(r.answers));
        if (r.outcome?.success && previous?.id === r.id && previous.phase === 'judge') confetti(content);
      }
    }
    round = r;
    const {meta,content,footer,timer} = nodes;
    meta.replaceChildren(el('strong','',MODE_LABELS[r.mode]),scoreLine(state.unanimousScore));
    const cue = el('p','unanimous-prompt');
    if (r.phase === 'topic') {
      cue.textContent = judge ? goalText(r.mode) : r.topicSetter+'さんがお題を選んでいます';
      content.replaceChildren(el('h2','','お題を決める'),cue);
    } else if (takingAnswers) {
      const waiting = hasAnswer || !r.participant;
      cue.textContent = waiting ? 'みんなの回答を待っています' : goalText(r.mode);
      content.replaceChildren(...(r.topic != null && !hasAnswer ? [el('h2','unanimous-topic',r.topic)] : []),cue);
      if (waiting) content.append(el('p','unanimous-count',r.done.length+' / '+r.total+'人が確定'));
      timer.update(r,{title:'回答'});
    } else {
      if (r.phase === 'result') {
        footer.replaceChildren(partyActions(state,send) ?? el('p','deck-message','ホストの操作を待っています。'));
      } else {
        nodes.reveal.update(r.revealed,judge,fresh);
        const allRevealed = r.answers.every(answer=>r.revealed.includes(answer.id));
        const footerKey = JSON.stringify([judge,allRevealed]);
        if (nodes.footerKey !== footerKey) {
          nodes.footerKey = footerKey;
          if (!judge) {
            cue.textContent = allRevealed ? '判定を待っています。' : 'カードの公開を待っています。';
            footer.replaceChildren(cue);
          } else if (allRevealed) {
            footer.replaceChildren(
              button('失敗',()=>send('unanimousJudge',{success:false},round)),
              button('成功',()=>send('unanimousJudge',{success:true},round),'primary'),
            );
          } else footer.replaceChildren(button('まとめて公開',()=>send('unanimousReveal',{player:null},round)));
        }
      }
    }
  }};
}

export const history = {
  list:record=>({topic:record.topic,meta:[MODE_LABELS[record.mode],outcomeText(record.success),historyCount(record)].join('・')}),
  detail(body,record,{me}) {
    const {originalSetter,judge} = record;
    historyParticipants(body,record.roster.map(p=>({...p,roles:[
      p.id === originalSetter ? 'お題決定者' : '',p.id === judge && judge !== originalSetter ? '判定代行' : '',
    ].filter(Boolean)})),{me});
    const section = el('section','unanimous-history');
    const time = record.settings.seconds === null ? 'なし' : record.settings.seconds+'秒';
    section.append(el('p','unanimous-history-mode',MODE_LABELS[record.mode]+'・'+outcomeText(record.success)),
      el('h3','unanimous-topic',record.topic),answerCards(record.answers),el('p','deck-message','回答制限時間 '+time));
    body.append(section);
  },
};
