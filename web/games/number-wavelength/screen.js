import {button,el} from '../../core/dom.js';
import {renderSettingRows} from '../../components/settings.js';
import {historyCount,historyParticipants} from '../../history-display.js';
import {trackComposition} from '../../text-input.js';
import {timedTurnUI,turnIsOpen} from '../../timed-turn.js';
import {ANSWER_LIMIT,MODE_LABELS,TOPIC_FIELDS,WAVELENGTH_FIELDS,cardText,checkedTopic} from '../../../shared/games/number-wavelength/settings.js';
import {createBoard,historyBoard,makeCard} from './board.js';

const resultText = success=>success ? 'クリア' : 'ゲームオーバー';
const eventLabels = {unanswered:'未回答',mistake:'順序ミス',timeout:'時間切れ',departed:'退出'};

export function scoreLine({clears,total}) {
  const rate = total ? Math.round(clears / total * 100)+'%' : '—';
  return el('span','wavelength-score','クリア '+clears+'/'+total+'（'+rate+'）');
}

function lifeLine({lives,initialLives}) {
  const node = el('strong','wavelength-life','🤍'+lives+'/'+initialLives);
  node.setAttribute('aria-label','残りライフ '+lives+' / '+initialLives);
  return node;
}

export function renderSettings(root,state,send) {
  const ids = state.players.filter(player=>player.participation === 'player').map(player=>player.id);
  const block = el('section','setup-fields wavelength-settings');
  block.append(el('h2','setup-heading','基本設定'));
  const fields = state.wavelengthHasPrevious ? WAVELENGTH_FIELDS.map(field=>field.key === 'setter'
    ? {...field,label:'次のお題決定者',nullLabel:'順番どおり'} : field) : WAVELENGTH_FIELDS;
  renderSettingRows(block,fields,{
    group:'basic',context:{ids},
    read:()=>({values:state.wavelengthSettings,host:state.host === state.me,playing:state.playing}),
    send:settings=>send('settings',{settings}),
  });
  root.append(block);
}

function topicDisplay(topic) {
  const node = el('div','wavelength-topic');
  const title = el('strong');
  const scale = el('div','wavelength-scale');
  const low = el('span');
  const high = el('span');
  scale.append(low,high);
  node.append(title,scale);
  if (topic) setTopic(node,topic);
  return node;
}

function setTopic(node,topic) {
  const [title,scale] = node.children;
  title.textContent = topic.topic;
  scale.firstElementChild.textContent = '1：'+topic.lowLabel;
  scale.lastElementChild.textContent = '100：'+topic.highLabel;
}

function textField(label,limit,changed,initial = '') {
  const input = el('input','wavelength-input');
  input.type = 'text';
  input.autocomplete = 'off';
  input.setAttribute('aria-label',label);
  input.placeholder = label;
  input.dataset.keyboardField = '';
  input.value = initial;
  let committed = initial;
  function update() {
    if (!composition.isComposing()) {
      const chars = [...input.value];
      if (chars.length > limit) input.value = chars.slice(0,limit).join('');
      committed = input.value;
    }
    changed();
  }
  const composition = trackComposition(input,update);
  input.addEventListener('input',update);
  return {input,composition,value:()=>committed};
}

export function updateTopicPanel(dialog,r) {
  const candidate = dialog.querySelector('[data-topic-candidate]');
  if (candidate && r.candidate) setTopic(candidate,r.candidate);
}

export function renderTopicPanel({body,r,topicAct,drafts}) {
  const random = el('section','topic-random');
  const candidate = topicDisplay(r.candidate);
  candidate.dataset.topicCandidate = '';
  const controls = el('div','action-row');
  const reroll = button('引き直す',()=>topicAct('wavelengthReroll'));
  const use = button('このお題で確定',()=>confirm('random'),'primary');
  controls.append(reroll,use);
  random.append(candidate,controls);

  const form = el('form','wavelength-custom');
  form.dataset.keyboardGroup = '';
  const submit = el('button','primary','入力したお題で確定');
  submit.type = 'submit';
  submit.dataset.keyboardSubmit = '';
  let pending = false;
  const saved = drafts.get('wavelength:'+r.id) ?? {};
  const inputs = TOPIC_FIELDS.map(({key,label,limit})=>({key,...textField(label,limit,update,saved[key])}));
  const read = ()=>Object.fromEntries(inputs.map(({key,value})=>[key,value()]));
  function update() {
    const value = read();
    drafts.set('wavelength:'+r.id,value);
    reroll.disabled = use.disabled = pending;
    submit.disabled = pending || inputs.some(field=>field.composition.isComposing()) || !checkedTopic(value);
  }
  async function confirm(source) {
    if (pending) return;
    pending = true;
    update();
    const accepted = await topicAct('wavelengthTopic',{source,topic:read()});
    pending = false;
    if (accepted) drafts.delete('wavelength:'+r.id);
    else update();
  }
  form.onsubmit = event=>{
    event.preventDefault();
    if (!submit.disabled && !inputs.some(field=>field.composition.blocksSubmit())) confirm('custom');
  };
  form.append(...inputs.map(field=>field.input),submit);
  body.append(random,el('h3','topic-label','自分で入力'),form);
  update();
}

function answerForm(cards,onChange,submitAnswer) {
  const form = el('form','wavelength-answer-form');
  form.dataset.keyboardGroup = '';
  const rows = el('div','wavelength-answer-rows');
  const submit = el('button','primary','回答を確定');
  submit.type = 'submit';
  submit.dataset.keyboardSubmit = '';
  const fields = [...cards].sort((a,b)=>a.number - b.number).map(card=>{
    const row = el('div','wavelength-answer-row');
    const field = textField(card.number+'の回答',ANSWER_LIMIT,onChange);
    const number = makeCard(card,'topic',{showOwner:false});
    row.append(number,field.input);
    rows.append(row);
    return {id:card.id,...field};
  });
  const read = ()=>Object.fromEntries(fields.map(({id,value})=>[id,cardText(value())]));
  const canSubmit = ()=>!fields.some(field=>field.composition.isComposing()) && Object.values(read()).every(Boolean);
  form.onsubmit = event=>{
    event.preventDefault();
    if (!submit.disabled && !fields.some(field=>field.composition.blocksSubmit())) submitAnswer(read());
  };
  form.append(rows,submit);
  return {form,read,setOpen(open) {
    for (const {input} of fields) input.readOnly = !open;
    submit.disabled = !open || !canSubmit();
  }};
}

function eventLine(round) {
  const values = Object.entries(eventLabels).flatMap(([kind,label])=>{
    const count = round.events.filter(event=>event.kind === kind).reduce((n,event)=>n + event.amount,0);
    return count ? [label+' '+count] : [];
  });
  return values.length ? el('p','wavelength-penalties',values.join('・')) : null;
}

export function createScreen() {
  let round, view, stage, send, serverNow;
  function reset() {
    clearTimeout(view?.autoTimer);
    view?.timer?.dispose();
    view?.board?.dispose();
    round = view = stage = null;
  }

  function autoAnswer(current) {
    if (view !== current || current.pending || !current.deadlineAnswers || current.autoAccepted) return;
    if (current.triedAtDeadline && round.clock.phase !== 'closing') return;
    if (current.triedInGrace) return;
    if (round.clock.phase === 'closing') current.triedInGrace = true;
    current.triedAtDeadline = true;
    submit(current,current.deadlineAnswers,true);
  }

  function refreshEntry(current) {
    if (!current.entry) return;
    current.entry.setOpen(current.timer.isOpen() && !current.pending);
  }

  async function submit(current,answers,automatic) {
    if (current.pending || !automatic && !current.timer.isOpen()) return;
    const base = round;
    current.pending = true;
    refreshEntry(current);
    const accepted = await send('wavelengthAnswer',{turn:base.clock.turn,answers,automatic},base);
    if (view !== current) return;
    current.pending = false;
    if (accepted && automatic) current.autoAccepted = true;
    if (!accepted && !automatic) autoAnswer(current);
    refreshEntry(current);
  }

  return {reset,render(root,state,sendAction,now,open,partyActions) {
    const r = state.round;
    const nextStage = JSON.stringify([r.id,r.phase,r.participant,r.done?.includes(state.me)]);
    const previous = round;
    if (stage !== nextStage) {
      reset();
      stage = nextStage;
      root.replaceChildren();
      const header = el('div','wavelength-meta');
      const timerPlace = el('div','wavelength-timer');
      const topic = el('div','wavelength-topic-place');
      const content = el('div','game-fill wavelength-content');
      const footer = el('div','game-footer wavelength-footer');
      root.append(header,timerPlace,topic,content,footer);
      const current = view = {header,content,footer};
      if (r.topic) topic.append(topicDisplay(r.topic));
      if (r.phase === 'answer' && r.cards.length) {
        current.entry = answerForm(r.cards,()=>refreshEntry(current),answers=>submit(current,answers,false));
        content.append(current.entry.form);
      } else if (r.phase === 'reveal' || r.phase === 'result') {
        current.board = createBoard(content);
      }
      if (r.clock) {
        current.timer = timedTurnUI(timerPlace,{serverNow:now,onOpenChange:accepting=>{
          if (current.entry && !accepting && round.clock.endsAt !== null &&
              now() >= round.clock.endsAt && !current.deadlineAnswers) {
            current.deadlineAnswers = current.entry.read();
            current.autoTimer = setTimeout(()=>autoAnswer(current),90);
          }
          refreshEntry(current);
          current.board?.setOpen(accepting);
        }});
      }
    }
    round = r;
    send = sendAction;
    serverNow = now;
    const {header,content,footer,timer,board} = view;
    header.replaceChildren(...(r.phase === 'result' ? [el('h2','wavelength-outcome',resultText(r.success))] : []),
      scoreLine(state.wavelengthScore),lifeLine(r));
    if (r.phase === 'topic') {
      content.replaceChildren(el('p','wavelength-wait',r.setter === state.me && r.participant
        ? 'お題を決めてください' : r.setter+'さんのお題決定を待っています'));
    } else if (r.phase === 'answer' && !view.entry) {
      content.replaceChildren(el('p','wavelength-wait','みんなの回答を待っています'));
    } else if (board) {
      const key = JSON.stringify([r.cards,r.revealed]);
      if (view.boardKey !== key) {
        view.boardKey = key;
        const animate = previous?.id === r.id && r.revealed.length > (previous.revealed?.length ?? 0) ? r.revealed.at(-1) : null;
        board.render(r,r.participant ? state.me : null,{animate,select:card=>{
          if (turnIsOpen(round.clock,serverNow())) open('wavelengthConfirm',{card:card.id,epoch:round.epoch,turn:round.clock.turn});
        }});
      }
      if (r.phase === 'result') {
        footer.replaceChildren(...[eventLine(r),partyActions(state,send) ??
          el('p','deck-message','ホストの操作を待っています。')].filter(Boolean));
      }
    }
    if (timer) timer.update(r.clock,{title:r.phase === 'answer' ? '回答' : '公開'});
    if (r.phase === 'answer' && r.clock.phase === 'closing') autoAnswer(view);
  }};
}

export function validRevealPanel(panel,r) {
  return r?.id === panel.round && r.phase === 'reveal' && r.participant && r.epoch === panel.data.epoch &&
    r.cards.some(card=>card.id === panel.data.card && card.status === 'held');
}

export function renderRevealPanel({body,r,active,close,liveState,serverNow,sendCurrent}) {
  const card = r.cards.find(item=>item.id === active.data.card);
  let pending = false;
  function acceptingTurn(latest) {
    if (!validRevealPanel(active,latest)) return null;
    const now = serverNow();
    if (turnIsOpen(latest.clock,now)) return latest.clock.turn;
    // A confirmation opened in the preceding window can still be sent during
    // the new start grace if someone else just revealed a card.
    if (now < latest.clock.startsAt && active.data.turn < latest.clock.turn) return active.data.turn;
    return null;
  }
  const yes = button('はい',async()=>{
    const latest = liveState()?.round;
    const turn = acceptingTurn(latest);
    if (pending || turn === null) return;
    pending = yes.disabled = true;
    const accepted = await sendCurrent('wavelengthReveal',{card:card.id,turn,epoch:latest.epoch},latest);
    if (!yes.isConnected) return;
    if (accepted) close();
    else pending = false;
  },'primary');
  const controls = el('div','action-row');
  controls.append(yes,button('いいえ',close));
  body.append(makeCard(card,r.mode,{showOwner:false}),el('p','wavelength-confirm-copy','これを場に出しますか？'),controls);
  function refresh() {
    if (!yes.isConnected) return;
    const latest = liveState()?.round;
    if (!validRevealPanel(active,latest) || latest.clock.endsAt !== null && serverNow() >= latest.clock.endsAt) {
      close();
      return;
    }
    yes.disabled = pending || acceptingTurn(latest) === null;
    requestAnimationFrame(refresh);
  }
  requestAnimationFrame(refresh);
}

export const history = {
  list:record=>({topic:record.topic?.topic ?? MODE_LABELS[record.mode],
    meta:[resultText(record.success),historyCount(record)].join('・')}),
  detail(body,record,{me}) {
    historyParticipants(body,record.roster.map(player=>({...player,roles:player.id === record.setter ? ['お題決定者'] : []})),{me});
    const section = el('section','wavelength-history');
    const meta = el('div','wavelength-meta');
    meta.append(el('strong','',resultText(record.success)),lifeLine(record));
    section.append(meta);
    if (record.topic) section.append(topicDisplay(record.topic));
    section.append(historyBoard(record));
    const penalty = eventLine(record);
    if (penalty) section.append(penalty);
    body.append(section);
  },
};
