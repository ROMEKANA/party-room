import {button,el} from './board.js';
import {rightNeighbor} from './config.js';
import {historyCount,historyParticipants} from './history-display.js';
import {HINT_MAX_LENGTH,HINT_SECONDS,HINT_TOPIC_MAX_LENGTH,hintText} from './hint-rules.js';
import {setting} from './settings.js';
import {timedTurnUI} from './timed-turn.js';

const writing = phase=>['prepare','select','closing'].includes(phase);
const noAnswer = {
  noHints:'有効なヒントがありませんでした',
  pass:'パス',
  answerTimeout:'時間切れ',
  answererLeft:'回答者が退出しました',
};

const timeOptions = HINT_SECONDS.map(value=>[value,value === null ? 'なし' : value+'秒']);
const timeText = seconds=>seconds === null ? 'なし' : seconds+'秒';

export function hintScore({correct,total}) {
  const score = el('div','hint-score');
  score.setAttribute('aria-label','全体正答率');
  score.append(el('strong','',total ? Math.round(correct / total * 100)+'%' : '—'),
    el('small','',correct+'/'+total+'問正解'));
  return score;
}

export function hintSettings(root,state,send) {
  const players = state.players.filter(p=>p.participation === 'player').map(p=>p.id);
  const {seconds,answerSeconds,answerer,setter} = state.hintSettings;
  const automatic = rightNeighbor(players,answerer);
  const editable = state.me === state.host && !state.playing;
  const asOptions = (ids,label = '自動')=>[[null,label],...ids.map(id=>[id,id])];
  const section = el('section','setup-fields hint-settings');
  section.append(el('h2','setup-heading','基本設定'),
    setting('ヒント記入制限時間','seconds',timeOptions,seconds,editable,send),
    setting('回答制限時間','answerSeconds',timeOptions,answerSeconds,editable,send),
    setting('次の回答者','answerer',asOptions(players),answerer,editable,send),
    setting('次のお題決定者','setter',asOptions(answerer ? players.filter(id=>id !== answerer) : [],
      automatic ? '自動（'+automatic+'）' : '自動'),setter,editable && Boolean(answerer),send));
  root.append(section);
  if (state.hintInterrupted) root.append(el('p','deck-message','プレイヤーが3人未満になったため、ラウンドを終了しました。'));
}

export function hintEntry({label,max,caption = '確定',initial = '',onInput,onSubmit,canSubmit = ()=>true}) {
  const form = el('form','hint-entry');
  const input = el('input');
  input.type = 'text';
  input.autocomplete = 'off';
  input.setAttribute('aria-label',label);
  input.value = initial;
  input.placeholder = label;
  const submit = el('button','primary',caption);
  submit.type = 'submit';
  let composing = false, confirmingConversion = false;
  function update() {
    submit.disabled = input.readOnly || composing || !hintText(input.value,max);
  }
  function inputChanged() {
    if (!composing) {
      const characters = [...input.value];
      if (characters.length > max) input.value = characters.slice(0,max).join('');
    }
    onInput?.(input.value);
    update();
  }
  input.addEventListener('compositionstart',()=>{composing = true; update();});
  input.addEventListener('compositionend',()=>{composing = false; inputChanged();});
  input.addEventListener('input',inputChanged);
  // Some IMEs dispatch Enter before delivering compositionend.
  input.addEventListener('keydown',event=>{
    if (event.key === 'Enter' && (composing || event.isComposing || event.keyCode === 229)) {
      // Let the IME accept the conversion and suppress a follow-on form submit.
      confirmingConversion = true;
      setTimeout(()=>{confirmingConversion = false;},0);
    }
  });
  form.onsubmit = event=>{
    event.preventDefault();
    if (!confirmingConversion && !submit.disabled && canSubmit()) onSubmit(input.value);
  };
  form.append(input,submit);
  update();
  return {
    form,input,
    settledText:()=>composing ? '' : hintText(input.value,max),
    setOpen(open) {input.readOnly = !open; update();},
  };
}

export function renderHintTopic(root,round,send,draft,onDraft) {
  const random = el('section','topic-random');
  const controls = el('div','action-row');
  controls.append(button('引き直す',()=>send('hintReroll')),
    button('このお題で確定',()=>send('hintTopic',{source:'random'}),'primary'));
  random.append(el('h3','topic-label','用意されたお題から'),el('p','dialog-word',round.candidate),controls);
  const custom = el('section','topic-custom');
  const entry = hintEntry({label:'自分で入力',max:HINT_TOPIC_MAX_LENGTH,caption:'入力したお題で確定',
    initial:draft,onInput:onDraft,onSubmit:text=>send('hintTopic',{source:'custom',text})});
  entry.input.dataset.key = round.id;
  custom.append(el('h3','topic-label','自分で入力'),entry.form);
  root.append(random,custom);
  return entry.input;
}

function hintGrid(hints,{review = false,result = false,change} = {}) {
  const grid = el('div','hint-grid');
  grid.style.setProperty('--hint-rows',Math.ceil(hints.length / 2));
  grid.style.setProperty('--hint-compact-rows',Math.ceil(hints.length / 3));
  for (const hint of hints) {
    const interactive = change && Boolean(hint.text);
    const card = interactive ? button('',()=>change(hint),'hint-card') : el('div','hint-card');
    if (!hint.enabled) card.classList.add('hint-excluded');
    if (interactive) {
      card.dataset.hintPlayer = hint.id;
      card.setAttribute('aria-pressed',String(hint.enabled));
    }
    if ((review || result) && !hint.enabled) card.setAttribute('aria-label',hint.id+'：'+(hint.text ? '無効 '+hint.text : '白紙'));
    const text = hint.text || (review || result ? '白紙' : '');
    card.append(el('strong','hint-card-text',text),el('small','hint-author',hint.id));
    grid.append(card);
  }
  return grid;
}

function resultHeading(root,round) {
  const status = el('h2','hint-outcome',round.outcome.correct ? '正解' : '不正解');
  status.classList.toggle('hint-incorrect',!round.outcome.correct);
  root.append(status,hintMeta(round.topic ?? '未確定',round.answer ?? noAnswer[round.outcome.reason] ?? '回答なし',round.answerer));
}

function hintMeta(topic,answer,answerer) {
  const meta = el('dl','hint-meta');
  if (topic != null) meta.append(el('dt','','お題'),el('dd','',topic));
  if (answer != null) meta.append(el('dt','',answerer ? '回答（'+answerer+'）' : '回答'),el('dd','',answer));
  return meta;
}

export function hintPlayer(player,round) {
  if (player.id === round.answerer) player.roles.push('回答者');
  if (player.id === round.topicSetter) player.roles.push('お題決定者');
  return player;
}

export function hintUI() {
  let round, nodes, key = '', pending = new Set();
  function reset() {
    nodes?.timer?.dispose();
    round = nodes = null;
    key = '';
  }
  function submitHint(nodes,send,serverNow,automatic) {
    const r = round;
    if (!r || !nodes.entry || !writing(r.phase) || pending.has(r.id) || Object.hasOwn(r,'ownHint')) return;
    if (!automatic && !nodes.timer.isOpen()) return;
    if (automatic) {
      if (nodes.autoSent || r.endsAt === null || serverNow() < r.endsAt) return;
      nodes.autoSent = true;
    }
    const text = nodes.entry.input.value;
    pending.add(r.id);
    nodes.entry.setOpen(false);
    send('hintSubmit',{turn:r.turn,text,automatic},r).finally(()=>{
      pending.delete(r.id);
      if (round?.id !== r.id || !nodes.entry.input.isConnected || Object.hasOwn(round,'ownHint')) return;
      nodes.entry.setOpen(nodes.timer.isOpen());
      // If a manual attempt spanned the deadline, use the draft in the automatic attempt.
      if (!automatic) submitHint(nodes,send,serverNow,true);
    });
  }
  function submitAnswer(current,send,text,automatic) {
    const r = round;
    if (nodes !== current || r?.phase !== 'answer' || current.answerPending || !text) return;
    current.answerPending = true;
    current.entry.setOpen(false);
    current.pass.disabled = true;
    send('hintAnswer',{turn:r.answerClock.turn,text,automatic},r).then(accepted=>{
      if (accepted || nodes !== current) return;
      current.answerPending = false;
      if (!automatic && current.deadlineText) {
        submitAnswer(current,send,current.deadlineText,true);
      } else if (current.timer.isOpen()) {
        current.entry.setOpen(true);
        current.pass.disabled = false;
      }
    });
  }
  return {reset,render(root,state,send,serverNow,open,partyActions) {
    const r = state.round;
    const writer = r.participant && state.me !== r.answerer;
    const judge = writer && state.me === r.topicSetter;
    const hasHint = Object.hasOwn(r,'ownHint');
    const phase = writing(r.phase) ? 'write' : r.phase;
    const screen = JSON.stringify([r.id,phase,writer,hasHint]);
    if (screen !== key) {
      reset();
      key = screen;
      root.replaceChildren();
      const center = el('div','game-fill hint-center');
      const footer = el('div','game-footer hint-footer');
      const score = el('div','hint-score-slot');
      root.append(score,center,footer);
      const current = nodes = {score,center,footer};
      if (phase === 'write' || phase === 'answer') {
        const timerPlace = el('div','hint-timer');
        root.prepend(timerPlace);
        if (phase === 'write' && writer && !hasHint) {
          current.entry = hintEntry({label:'ヒントを1単語で入力',max:HINT_MAX_LENGTH,
            onSubmit:()=>submitHint(current,send,serverNow,false)});
          footer.append(current.entry.form);
        } else if (phase === 'answer' && r.participant && !writer) {
          const canPass = ()=>nodes === current && current.timer.isOpen() && !current.answerPending;
          current.entry = hintEntry({label:'回答を入力',max:HINT_TOPIC_MAX_LENGTH,
            canSubmit:canPass,onSubmit:text=>submitAnswer(current,send,text,false)});
          current.pass = button('パス',()=>{
            if (canPass()) open('hintPass',{turn:round.answerClock.turn,canPass});
          });
          footer.append(current.entry.form,current.pass);
        }
        current.timer = timedTurnUI(timerPlace,{serverNow,onOpenChange:accepting=>{
          if (!current.entry) return;
          if (phase === 'write') {
            current.entry.setOpen(accepting && !pending.has(r.id));
            if (!accepting) submitHint(current,send,serverNow,true);
            return;
          }
          const {endsAt} = round.answerClock;
          if (!accepting && endsAt !== null && serverNow() >= endsAt && current.deadlineText === undefined) {
            current.deadlineText = current.entry.settledText();
            submitAnswer(current,send,current.deadlineText,true);
          }
          const enabled = accepting && !current.answerPending;
          current.entry.setOpen(enabled);
          current.pass.disabled = !enabled;
        }});
      }
    }
    round = r;
    const {score,center,footer} = nodes;
    score.replaceChildren(hintScore(state.hintScore));
    if (phase === 'answer' && r.answerClock) nodes.timer.update(r.answerClock,{title:'回答'});
    const headline = title=>el('h2','hint-stage-title',title);
    if (phase === 'topic') {
      center.replaceChildren(headline('お題を決める'),el('p','deck-message',
        judge ? 'お題を選んでください。' : 'お題決定者を待っています。'));
    } else if (phase === 'write') {
      center.replaceChildren();
      if (writer) center.append(el('p','hint-topic',r.topic));
      const message = writer ? hasHint ? '確定済み：'+(r.ownHint || '白紙') : '相談せず、ヒントを1単語で書いてください。' :
        'ヒントの確定を待っています。';
      center.append(el('p','hint-prompt',message));
      if (!writer) center.append(el('p','hint-prompt',r.done.length+' / '+r.total+' 人が確定'));
      nodes.timer.update(r,{title:'ヒント記入'});
    } else if (phase === 'review' && !writer) {
      center.replaceChildren(headline('ヒントを照合中'),el('p','deck-message','有効なヒントが公開されるまでお待ちください。'));
    } else {
      const focusedHint = center.contains(document.activeElement) ? document.activeElement.dataset.hintPlayer : null;
      center.replaceChildren();
      center.classList.add('hint-with-grid');
      if (phase === 'result') resultHeading(center,r);
      else if (phase === 'review') center.append(headline('ヒントを照合'),hintMeta(r.topic));
      else center.append(headline(phase === 'answer' ? 'お題を当てる' : '正誤判定'),hintMeta(r.topic,r.answer));
      center.append(hintGrid(r.hints,{
        review:phase === 'review',result:phase === 'result',
        change:phase === 'review' && judge ? hint=>send('hintToggle',{player:hint.id,enabled:!hint.enabled},r) : null,
      }));
      if (focusedHint) [...center.querySelectorAll('button.hint-card')].find(card=>card.dataset.hintPlayer === focusedHint)?.focus({preventScroll:true});
      if (phase === 'review') {
        footer.replaceChildren(button('判定ルール',()=>open('rules')));
        if (judge) footer.append(button('照合終了',()=>send('hintReview',{},r),'primary'));
      } else if (phase === 'judge') {
        footer.replaceChildren(...(judge ? [
          button('不正解',()=>send('hintJudge',{correct:false},r)),
          button('正解',()=>send('hintJudge',{correct:true},r),'primary'),
        ] : [el('p','deck-message','お題決定者の判定を待っています。')]));
      } else if (phase === 'answer' && !nodes.entry) {
        footer.replaceChildren(el('p','deck-message','回答者の確定を待っています。'));
      } else if (phase === 'result') {
        footer.replaceChildren(partyActions(state,send) ?? el('p','deck-message','ホストの操作を待っています。'));
      }
    }
  }};
}

export const hintHistoryHandler = {
  list:record=>({topic:record.topic ?? 'お題未確定',meta:(record.correct ? '正解' : '不正解')+'・'+historyCount(record)}),
  detail(body,record,{me}) {
    const participants = record.roster.map(player=>({
      ...player,roles:[player.id === record.answerer ? '回答者' : '',
        player.id === record.originalSetter ? 'お題決定者' : '',
        player.id === record.substitute ? '代行' : ''].filter(Boolean),
    }));
    historyParticipants(body,participants,{me});
    const content = el('section','hint-history');
    resultHeading(content,record);
    content.append(hintGrid(record.hints,{result:true}),el('p','deck-message',
      'ヒント記入制限時間：'+timeText(record.settings.seconds)));
    if (Object.hasOwn(record.settings,'answerSeconds')) {
      content.append(el('p','deck-message','回答制限時間：'+timeText(record.settings.answerSeconds)));
    }
    body.append(content);
  },
};

export function hintRules(root) {
  const sections = [
    ['遊び方','お題決定者がお題を選び、回答者以外の全員が相談せずにヒントを1つずつ書きます。お題決定者がヒントを照合して除外し、回答者は残ったヒントから1回だけ答えます。全ヒントが無効の場合は不正解です。'],
    ['回答制限時間','初期値は60秒です。設定で制限なしも選べます。時間切れ時は入力済みの有効な回答を自動で確定します。確定できなければ不正解です。'],
    ['基本ルール','ヒントは実在する1単語とし、お題そのものを直接示さないこと。'],
    ['① 重複するヒント（すべて除外）','2人以上が同じヒントを書いた場合、該当するヒントは1つも残さずすべて除外する。',
      ['完全に同じ単語','漢字・ひらがな・カタカナなどの表記違い','単数形・複数形・活用形などの違い',
        '同じ単語の別言語での表記','例：りんご／林檎／Apple']],
    ['② 無効なヒント（個別に除外）',null,
      ['お題そのもの、またはお題を翻訳した単語','お題と同じ語根を持つ単語や、お題の全部・一部を利用した派生語',
        '意味に関係なく発音が似ているだけの単語やダジャレ','造語や複数の単語を無理につなげた言葉',
        '数字・記号のみで構成されたヒント']],
    ['③ 判定時の注意','意味が似ているだけの別の単語は、重複とはみなさない。一般的な複合語、固有名詞、擬音語は使用できる。数字・記号を含む一般的な名称も使用できる。\n最終的な有効・無効の判定は、お題決定者が行う。'],
  ];
  for (const [title,description,points] of sections) {
    const section = el('section','hint-rule');
    section.append(el('h3','',title));
    if (description) section.append(el('p','',description));
    if (points) {
      const list = el('ul');
      list.append(...points.map(point=>el('li','',point)));
      section.append(list);
    }
    root.append(section);
  }
}
