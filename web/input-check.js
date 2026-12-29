import {button,el} from './core/dom.js';
import {renderPlayers} from './player-display.js';
import {timedTurnUI} from './timed-turn.js';
import {trackComposition} from './text-input.js';

export function canOpenInputTest(state) {
  return Boolean(state?.me && state.me === state.host && !state.game && !state.playing);
}

export function showInputTest(root,onBack,diagnostics) {
  const controller = new AbortController();
  const head = el('div','input-test-head');
  const title = el('h1','','入力テスト');
  title.tabIndex = -1;
  head.append(title,button('ロビーに戻る',onBack));
  const result = el('output','input-test-result','');
  result.setAttribute('aria-label','確定結果');
  result.setAttribute('aria-live','polite');
  const forms = el('div','input-test-forms');
  const examples = [];
  function example(id,label,multiline = false,withSubmit = true) {
    const form = el('form','input-test-example');
    form.dataset.keyboardGroup = '';
    const caption = el('label','',label);
    caption.htmlFor = id;
    const input = el(multiline ? 'textarea' : 'input');
    input.id = id;
    input.dataset.keyboardField = '';
    input.autocomplete = 'off';
    input.maxLength = multiline ? 120 : 30;
    input.placeholder = multiline ? '120文字まで' : '30文字まで';
    input.required = withSubmit;
    if (multiline) input.rows = 2;
    const composition = trackComposition(input);
    form.append(caption,input);
    if (withSubmit) {
      const submit = el('button','primary','確定');
      submit.type = 'submit';
      submit.dataset.keyboardSubmit = '';
      form.append(submit);
    }
    form.onsubmit = event=>{
      event.preventDefault();
      if (!withSubmit || composition.blocksSubmit()) return;
      result.textContent = input.value;
      input.blur();
    };
    forms.append(form);
    examples.push({form,input});
  }
  example('input-test-line','1行入力');
  example('input-test-other','切り替え用の入力欄',false,false);
  example('input-test-notes','複数行入力',true);
  const multiform = el('form','input-test-example input-test-multiple');
  multiform.dataset.keyboardGroup = '';
  const multiple = [24,57,86].map(number=>{
    const row = el('label','input-test-number',String(number));
    row.dataset.keyboardRow = '';
    const input = el('input');
    input.dataset.keyboardField = '';
    input.maxLength = 20;
    input.required = true;
    input.placeholder = '数字に対する回答';
    row.append(input);
    multiform.append(row);
    return {input,composition:trackComposition(input)};
  });
  const multiSubmit = el('button','primary','一括確定');
  multiSubmit.type = 'submit';
  multiSubmit.dataset.keyboardSubmit = '';
  multiform.append(multiSubmit);
  multiform.onsubmit = event=>{
    event.preventDefault();
    if (multiple.some(({composition})=>composition.blocksSubmit())) return;
    result.textContent = multiple.map(({input})=>input.value).join(' / ');
    document.activeElement.blur();
  };
  forms.prepend(multiform);

  const roster = el('div','players input-test-players');
  const roundLabel = el('strong','input-test-round','ラウンド 1');
  const timerPlace = el('div','input-test-timer');
  const topic = el('h2','input-test-topic','好きな果物は？');
  const cue = el('p','input-test-cue','お題に合う回答を入力してください。数字つきの欄では、それぞれの数字に合う回答を入力してください。');
  const sample = el('section','game-layout input-test-sample');
  sample.append(roster,roundLabel,timerPlace,topic,cue);
  const options = el('div','input-test-options');
  function select(label,choices) {
    const caption = el('label','',label);
    const values = el('select');
    for (const [value,text] of choices) {
      const option = el('option','',text);
      option.value = value;
      values.append(option);
    }
    caption.append(values);
    options.append(caption);
    return values;
  }
  const layout = select('画面',[['simple','単純フォーム'],['3','模擬ゲーム・3人'],['10','模擬ゲーム・10人']]);
  const length = select('お題',[['short','短い'],['long','長い']]);
  const duration = select('制限時間',[['0','なし'],['15','15秒'],['60','60秒']]);
  const syncLabel = el('label','');
  const sync = el('input');
  sync.type = 'checkbox';
  syncLabel.append(sync,'模擬同期');
  options.append(syncLabel);
  let now = Date.now(), tick = 0;
  const mockPlayers = count=>Array.from({length:count},(_,i)=>({
    id:'参加者'+(i+1),roles:i === 0 ? ['親','ホスト'] : i === 1 ? ['お題決定者'] : [],
    score:i % 3,mark:sync.checked && i < tick % count ? 'done' : undefined,
  }));
  const fields = [...examples,...multiple].map(({input})=>input);
  const timer = timedTurnUI(timerPlace,{serverNow:Date.now,signal:controller.signal,onOpenChange:open=>{
    if (!open) {
      const active = fields.includes(document.activeElement) ? document.activeElement : null;
      const filled = fields.filter(input=>input.value);
      result.textContent = '時間切れ：'+(active?.value || filled.map(input=>input.value).join(' / ') || '未回答');
      active?.blur();
    }
    for (const input of fields) input.readOnly = !open;
    for (const submit of forms.querySelectorAll('[type=submit]')) submit.disabled = !open;
  }});
  function updatePlayers() {
    if (layout.value === 'simple') return;
    renderPlayers(roster,mockPlayers(Number(layout.value)),{me:'参加者1'});
  }
  function applyRound() {
    const simple = layout.value === 'simple';
    sample.hidden = multiform.hidden = simple;
    length.disabled = duration.disabled = sync.disabled = simple;
    topic.textContent = length.value === 'short' ? '好きな果物は？' :
      '今までに食べたことのあるものの中で、旅行に行ったときに自分や家族のために買って帰りたい、いちばん好きな果物やお菓子は？';
    updatePlayers();
    now = Date.now();
    const seconds = simple ? 0 : Number(duration.value);
    timer.update({phase:'select',startsAt:now,endsAt:seconds ? now+seconds*1000 : null},{title:'回答'});
  }
  for (const control of [layout,length,duration]) control.onchange = applyRound;
  sync.onchange = updatePlayers;
  const syncInterval = setInterval(()=>{
    if (sync.checked) {
      tick++;
      updatePlayers();
      cue.textContent = 'お題に合う回答を入力してください。確定済み '+(tick % Number(layout.value))+'人';
    } else {
      cue.textContent = 'お題に合う回答を入力してください。数字つきの欄では、それぞれの数字に合う回答を入力してください。';
    }
  },850);

  const debug = el('details','input-test-debug');
  debug.append(el('summary','','表示の計測'));
  const readings = el('pre');
  debug.append(readings);
  const samples = [];
  let previous = '';
  const debugInterval = setInterval(()=>{
    if (!debug.open) return;
    const view = diagnostics?.();
    if (!view) return;
    const format = node=>{
      const box = node?.getBoundingClientRect();
      return box ? [box.left,box.top,box.width,box.height].map(Math.round).join(',') : '—';
    };
    const active = document.activeElement;
    const measurement = [
      'viewport '+[view.width,view.height,view.offsetLeft,view.offsetTop,view.scale].join(','),
      'layout '+view.layoutWidth+'×'+view.layoutHeight+' / scrollY '+view.scrollY,
      '基準 '+Math.round(view.baseline)+' / 閾値 '+Math.round(view.threshold)+' / '+view.reason,
      'フォーカス '+(fields.includes(active) ? fields.indexOf(active)+1 : '—'),
      '入力 '+format(root.querySelector('[data-keyboard-active]'))+
        ' / 確定 '+format(root.querySelector('[data-keyboard-docked] [data-keyboard-submit]')),
      'お題 '+format(sample.hidden ? null : topic)+' / 残り時間 '+format(sample.hidden ? null : timerPlace),
    ].join('\n');
    if (measurement === previous) return;
    previous = measurement;
    samples.push(measurement);
    if (samples.length > 8) samples.shift();
    readings.textContent = samples.slice().reverse().join('\n\n');
  },150);
  controller.signal.addEventListener('abort',()=>{
    clearInterval(syncInterval);
    clearInterval(debugInterval);
  },{once:true});
  const clear = button('リセット',()=>{
    for (const form of forms.children) form.reset();
    result.textContent = '';
    applyRound();
  });
  const summary = el('div','input-test-summary');
  summary.append(el('h2','','確定結果'),result,clear);
  root.replaceChildren(head,options,sample,forms,summary,debug);
  applyRound();
  root.hidden = false;
  title.focus({preventScroll:true});
  return ()=>controller.abort();
}
