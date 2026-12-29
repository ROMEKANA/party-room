import {VERSION} from '/version.js';
import {HINT_GAME,NUMBER_WAVELENGTH,PERSONAL_QUIZ,TIER,UNANIMOUS_GAME} from '/games.js';

const frame = document.querySelector('#game');
const output = document.querySelector('#result');
const write = text=>{output.textContent += text+'\n';};
const pause = ms=>new Promise(resolve=>setTimeout(resolve,ms));
const players = [];
let viewport, win, doc, heartbeat;

window.prepareInputFrame = browser=>{
  browser.addEventListener('error',event=>write('Browser error: '+(event.message ?? event.target?.src)),true);
  viewport = Object.assign(new browser.EventTarget(),{
    width:320,height:568,offsetLeft:0,offsetTop:0,scale:1,
  });
  Object.defineProperty(browser,'visualViewport',{value:viewport});
  Object.defineProperty(browser.navigator,'maxTouchPoints',{value:1});
  Object.defineProperty(browser.document.documentElement,'clientHeight',{get:()=>viewport.height});
  browser.sessionStorage.removeItem('tier-studio-session');
  browser.sessionStorage.removeItem('party-room-refresh');
};

function check(ok,message) {
  if (!ok) throw new Error(message);
}
async function waitFor(predicate,description,timeout = 4000) {
  const end = performance.now()+timeout;
  do {
    const value = await predicate();
    if (value) return value;
    await pause(30);
  } while (performance.now() < end);
  throw new Error('Timeout: '+description);
}
async function call(path,token,body) {
  const response = await fetch('/api/'+path,{
    method:body ? 'POST' : 'GET',
    headers:{'X-App-Version':VERSION,...(token ? {Authorization:'Bearer '+token} : {}),
      ...(body ? {'Content-Type':'application/json'} : {})},
    body:body ? JSON.stringify(body) : undefined,
  });
  const result = await response.json();
  check(response.ok,path+' '+(body?.type ?? '')+' '+result.error);
  return result;
}
async function action(token,type,fields) {
  const {state} = await call('state',token);
  return (await call('action',token,{type,id:crypto.randomUUID(),scope:state.scope,game:state.game,
    hostEpoch:state.hostEpoch,round:state.round?.id ?? null,version:state.round?.version ?? 0,...fields})).state;
}
const query = selector=>doc.querySelector(selector);
async function keyboard(height,offsetTop = 0,width = 320) {
  Object.assign(viewport,{height,offsetTop,width});
  viewport.dispatchEvent(new win.Event('resize'));
  await new Promise(resolve=>win.requestAnimationFrame(()=>win.requestAnimationFrame(resolve)));
}
function rect(element) {
  const {top,bottom} = element.getBoundingClientRect();
  return [Math.round(top),Math.round(bottom)];
}
function inputValue(input,value) {
  input.value = value;
  input.dispatchEvent(new win.InputEvent('input',{bubbles:true,data:value}));
}
async function measure(label,input,topic) {
  await pause(100);
  const submit = query('[data-keyboard-docked] [data-keyboard-submit]');
  const values = {height:viewport.height,offset:viewport.offsetTop,
    actual:win.visualViewport.height,focused:doc.activeElement === input,
    style:doc.documentElement.style.getPropertyValue('--viewport'),touch:win.navigator.maxTouchPoints,
    dock:input.hasAttribute('data-keyboard-active'),field:rect(input),
    topic:topic && rect(topic),submit:submit && rect(submit),
    content:topic && rect(query('#party')),timer:topic && rect(query('#party .timed-turn')),
    players:topic && rect(query('#players'))};
  write(label+' '+JSON.stringify(values));
  return values;
}
async function run() {
  const mode = new URLSearchParams(location.search).has('baseline');
  await new Promise(resolve=>{
    frame.addEventListener('load',resolve,{once:true});
    frame.src = '/_test/input-frame';
  });
  win = frame.contentWindow;
  doc = frame.contentDocument;
  const prefix = '試'+Date.now().toString(36).slice(-3);
  const names = Array.from({length:10},(_,index)=>prefix+index);
  await waitFor(()=>query('#brand-version')?.textContent,'application bootstrap');
  await pause(150);
  const input = query('#name');
  input.focus();
  check(doc.activeElement === input,'入室欄のフォーカス');
  inputValue(input,names[0]);
  await keyboard(280);
  const entry = await measure('入室',input);
  check(entry.dock && entry.field[1] <= 280,'入室欄がキーボードに重なっています');
  query('#join button[type=submit]').click();
  const host = await waitFor(()=>win.sessionStorage.getItem('tier-studio-session'),'入室');
  players.push(host);
  await keyboard(568);
  query('#menu').click();
  (await waitFor(()=>[...doc.querySelectorAll('#dialog button')].find(button=>button.textContent === '入力テスト'),'入力テスト')).click();
  const sample = await waitFor(()=>query('#input-test-line'),'入力テストの1行欄');
  sample.focus();
  inputValue(sample,'サンプル');
  await keyboard(205,16);
  const test = await measure('入力テスト',sample);
  check(test.dock && test.field[1] <= 221,'入力テストのドックが見切れています');
  if (!mode) {
    const layout = query('.input-test-options select');
    layout.value = '10';
    layout.dispatchEvent(new win.Event('change'));
    query('.input-test-options [type=checkbox]').click();
    const other = query('#input-test-other');
    other.focus();
    await keyboard(205,16,319);
    check(query('[data-keyboard-active]') === other && !query('[data-keyboard-docked] [data-keyboard-submit]'),
      '確定ボタンなしの欄に切り替えられません');
    const textarea = query('#input-test-notes');
    textarea.focus();
    inputValue(textarea,'1行目\n2行目');
    await keyboard(205,16,319);
    check(query('[data-keyboard-active]') === textarea && query('.input-test-players').children.length === 10,
      '模擬ゲームの複数行入力が表示されません');
    textarea.form.requestSubmit();
    check(query('.input-test-result').textContent === '1行目\n2行目','複数行を確定できません');
  }
  await keyboard(568);
  query('.input-test-head button').click();
  for (const name of names.slice(1)) players.push((await call('join',null,{name,avatarId:'cat'})).token);
  heartbeat = setInterval(()=>{
    for (const token of players.slice(1)) void call('state',token).catch(()=>{});
  },3500);
  await action(host,'browse',{choice:PERSONAL_QUIZ});
  await action(host,'choose',{choice:PERSONAL_QUIZ});
  await action(host,'settings',{settings:{nominatedParent:names[0],seconds:15}});
  await action(host,'settings',{settings:{nominatedSetter:names[1]}});
  await action(host,'start');
  const {round} = (await call('state',host)).state;
  const setter = players[names.indexOf(round.setter)];
  await action(setter,'quizTopic',{source:'custom',text:'好きな果物は？'});
  const field = await waitFor(()=>query('.quiz-entry input:not([readonly])'),'実ゲームの回答欄');
  const topic = query('.quiz-topic');
  field.focus();
  await keyboard(205,16);
  const short = await measure('個人クイズ / 10人 / 短いお題',field,topic);
  await keyboard(205,16,319);
  const alternate = await measure('個人クイズ / 1px 幅変動',field,topic);
  if (mode) return;
  {
    check(short.dock && alternate.dock,'編集中の幅変動でドックが外れました');
    const clip = query('#party').getBoundingClientRect();
    check(short.topic[0] >= Math.max(16,clip.top-1,short.timer[1]-1) && short.topic[1] <= Math.min(short.field[0],clip.bottom+1),
      'お題と入力欄を同時に読めません');
  }
  await keyboard(205,16);
  inputValue(field,'りんご');
  field.setSelectionRange(1,2);
  field.dispatchEvent(new win.CompositionEvent('compositionstart',{bubbles:true}));
  const current = await waitFor(async()=>{
    const {state} = await call('state',players[2]);
    return state.round.phase === 'select' && state.round;
  },'他の回答者の受付');
  await action(players[2],'quizAnswer',{turn:current.turn,text:'みかん',automatic:false});
  await pause(900);
  check(query('.quiz-entry input') === field && doc.activeElement === field &&
    field.value === 'りんご' && field.selectionStart === 1 && field.selectionEnd === 2,
    '他プレイヤーの回答による同期で入力状態が変わりました');
  field.dispatchEvent(new win.CompositionEvent('compositionend',{bubbles:true}));
  await keyboard(568);
  check(!field.hasAttribute('data-keyboard-active'),'キーボードを閉じてもドックが残っています');
  field.focus();
  await keyboard(205,16);
  check(field.hasAttribute('data-keyboard-active'),'キーボードを再度開いてもドックされません');
  // 編集中の日本語入力を、締切でゲーム本来の自動提出が取り込む。
  field.dispatchEvent(new win.CompositionEvent('compositionstart',{bubbles:true}));
  await waitFor(()=>!field.isConnected,'締切での画面遷移',19000);
  await waitFor(()=>query('.quiz-parent .quiz-answer'),'回答の公開');
  const {state} = await call('state',host);
  const answer = state.round.answers?.find(item=>item.id === names[0]);
  check(answer?.text === 'りんご','締切時の入力が取り込まれませんでした');
  check(!query('[data-keyboard-docked]'),'締切後にドックが残っています');
  {
    for (const item of state.round.answers.filter(answer=>answer.id !== names[0])) {
      await action(host,'quizVerdict',{player:item.id,correct:false});
    }
    await action(host,'quizFinish');
    await keyboard(568);
    await action(host,'start');
    const next = (await call('state',host)).state.round;
    const longTopic = '旅行へ行くときに家族や友達へのお土産として自分でも買いたくなるものを、今までの旅行を思い出しながら選ぶとしたら？';
    await action(players[names.indexOf(next.setter)],'quizTopic',{source:'custom',text:longTopic});
    const nextField = await waitFor(()=>query('.quiz-entry input:not([readonly])'),'次ラウンドの回答欄');
    nextField.focus();
    await keyboard(145,16);
    const nextTopic = query('.quiz-topic');
    const long = await measure('個人クイズ / 10人 / 長いお題',nextField,nextTopic);
    const region = query('#party');
    check(long.dock && nextTopic.textContent === longTopic && region.scrollHeight > region.clientHeight,
      '狭い表示領域で長いお題のスクロールができません');
    region.scrollTop += nextTopic.getBoundingClientRect().top - region.getBoundingClientRect().top;
    check(nextTopic.getBoundingClientRect().top >= region.getBoundingClientRect().top - 1,
      '長いお題の先頭に到達できません');
    region.scrollTop = region.scrollHeight;
    check(nextTopic.getBoundingClientRect().bottom <= region.getBoundingClientRect().bottom+1 &&
      rect(nextField)[1] === long.field[1],'長いお題の末尾または編集中の欄に届きません');
  }
  write('他者の提出、IMEイベント、カーソル選択、再開閉、締切自動確定を検証');
  await keyboard(568);
  await action(host,'lobby');
  for (const token of players.slice(3).reverse()) await action(token,'leave');
  players.length = 3;
  await checkOtherGames(host,names);
}

async function checkOtherGames(host,names) {
  async function start(game,settings) {
    for (const token of players) await call('state',token);
    await action(host,'browse',{choice:game});
    await action(host,'choose',{choice:game});
    await action(host,'settings',{settings});
    return (await action(host,'start')).round;
  }
  async function verify(label,selector,context) {
    const field = await waitFor(()=>query(selector),label+'の入力欄');
    field.focus();
    await keyboard(245,12);
    const dock = await waitFor(()=>query('[data-keyboard-active]'),label+'のドック');
    const clip = query(context).getBoundingClientRect();
    check(dock === field && rect(dock)[0] >= clip.bottom-1 && rect(dock)[1] <= 257,
      label+'の入力欄が可視領域に収まりません');
    write(label+' '+JSON.stringify({field:rect(dock),visibleContent:[Math.round(clip.top),Math.round(clip.bottom)]}));
    return field;
  }
  async function reset() {
    await keyboard(568);
    await action(host,'lobby');
  }
  await action(host,'browse',{choice:PERSONAL_QUIZ});
  await action(host,'choose',{choice:PERSONAL_QUIZ});
  await action(host,'settings',{settings:{nominatedParent:names[1]}});
  await action(host,'settings',{settings:{nominatedSetter:names[0]}});
  await action(host,'start');
  const quizTopic = await verify('個人クイズ・出題','.topic-picker-dialog input','#dialog');
  inputValue(quizTopic,'お題の自由入力');
  quizTopic.form.requestSubmit();
  await keyboard(568);
  await verify('個人クイズ・予想回答','.quiz-entry input:not([readonly])','#party');
  await reset();
  for (const mode of ['match','distinct']) {
    await start(UNANIMOUS_GAME,{mode,setter:names[0]});
    await verify('全員一致・'+mode+'・出題','.topic-picker-dialog input','#dialog');
    await action(host,'unanimousTopic',{source:'custom',text:'好きな食べ物'});
    await keyboard(568);
    await verify('全員一致・'+mode+'・回答','.unanimous-entry textarea:not([readonly])','#party');
    await reset();
  }
  const tier = await start(TIER,{mode:4,nominatedMode1Setter:names[0],difficulty:'easy',cardsPerPlayer:2});
  const tierSetter = players[names.indexOf(tier.setter)];
  if (tierSetter === host) await verify('Tier表・お題','.topic-picker-dialog input','#dialog');
  await action(tierSetter,'topic',{source:'custom',word:'Tier表のお題'});
  await keyboard(568);
  const word = await verify('Tier表・単語提出','.input-form input','#dialog');
  inputValue(word,'入力テスト');
  word.form.requestSubmit();
  const edit = await waitFor(()=>query('.own-cards button'),'Tier表の投稿済みカード');
  edit.click();
  await verify('Tier表・投稿修正','.input-form input','#dialog');
  await reset();
  const hint = await start(HINT_GAME,{answerer:names[1],setter:names[0]});
  const hintSetter = players[names.indexOf(hint.topicSetter)];
  if (hintSetter === host) await verify('ヒント・出題','.topic-picker-dialog input','#dialog');
  await action(hintSetter,'hintTopic',{source:'custom',text:'ヒントのお題'});
  await keyboard(568);
  await verify('ヒント・記入','.hint-entry input:not([readonly])','#party');
  await reset();
  const asking = await start(HINT_GAME,{answerer:names[0],setter:names[1]});
  const askingSetter = players[names.indexOf(asking.topicSetter)];
  const writing = await action(askingSetter,'hintTopic',{source:'custom',text:'ヒントのお題'});
  await waitFor(async()=> (await call('state',askingSetter)).state.round.phase === 'select','ヒント受付');
  for (const [index,token] of players.slice(1).entries()) {
    await action(token,'hintSubmit',{turn:writing.round.turn,text:'ヒント'+index});
  }
  await action(askingSetter,'hintReview');
  await verify('ヒント・回答','.hint-entry input:not([readonly])','#party');
  await reset();
  await start(NUMBER_WAVELENGTH,{cardsPerPlayer:3,setter:names[0]});
  const topicField = await verify('数字波長・構造化出題','.topic-picker-dialog input','#dialog');
  const topicFields = [...doc.querySelectorAll('.topic-picker-dialog input')];
  check(topicFields.length === 3,'尺度のお題欄が不足しています');
  const topicValues = ['好きな動物','苦手','好き'];
  topicFields.forEach((input,index)=>inputValue(input,topicValues[index]));
  topicField.focus();
  topicFields[2].focus();
  await keyboard(245,12,319);
  check(query('[data-keyboard-active]') === topicFields[2],'お題の尺度欄へドックが移りません');
  topicFields[2].form.requestSubmit();
  await keyboard(568);
  const first = await verify('数字波長・3枚の回答','.wavelength-answer-form input:not([readonly])','#party');
  const rows = [...doc.querySelectorAll('.wavelength-answer-form input')];
  check(rows.length === 3 && rows[0] === first,'数字波長の回答欄が不足しています');
  for (const index of [2,1,0]) {
    rows[index].focus();
    await keyboard(245,12,319);
    check(query('[data-keyboard-active]') === rows[index],'数字波長の回答切り替えに追従しません');
    inputValue(rows[index],'回答'+index);
  }
  first.form.requestSubmit();
  await waitFor(()=>!first.isConnected,'数字波長の回答後に待機画面へ遷移');
  await reset();
}

document.querySelector('#run').onclick = async event=>{
  event.target.disabled = true;
  output.textContent = '';
  try {
    await run();
    write('PASS');
  } catch (error) {
    write('FAIL '+error.message);
  } finally {
    frame.src = 'about:blank';
    clearInterval(heartbeat);
    for (const token of players.reverse()) await action(token,'leave').catch(()=>{});
    players.length = 0;
    event.target.disabled = false;
  }
};
