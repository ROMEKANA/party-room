import test from 'node:test';
import assert from 'node:assert/strict';
import {createTopicPicker} from '../web/components/topic-picker.js';
import {clientGames} from '../web/core/game-registration.js';

class Element extends EventTarget {
  children = [];
  dataset = {};
  value = '';
  classList = {add() {}};
  attributes = new Map();

  setAttribute(name,value) {this.attributes.set(name,value);}
  append(...nodes) {this.children.push(...nodes);}
  get firstElementChild() {return this.children[0];}
  get lastElementChild() {return this.children.at(-1);}
}

function mount(t,game,kind,{candidate = '候補',send = ()=>true} = {}) {
  const previous = globalThis.document;
  globalThis.document = {createElement:()=>new Element()};
  t.after(()=>{
    if (previous) globalThis.document = previous;
    else delete globalThis.document;
  });
  const config = clientGames.get(game).panels[kind].topicPicker(send);
  const picker = createTopicPicker({...config,candidate,clearError() {}});
  const [random,custom] = picker.root.children;
  const [randomHeading,preview,controls] = random.children;
  const [customHeading,form] = custom.children;
  const [reroll,use] = controls.children;
  const submit = form.lastElementChild;
  const inputs = form.children.slice(0,-1);
  assert.equal(randomHeading.textContent,'用意されたお題から');
  assert.equal(customHeading.textContent,'自分で入力');
  assert.deepEqual([reroll,use,submit].map(node=>node.textContent),
    ['引き直す','このお題で確定','入力したお題で確定']);
  assert.equal(reroll.type,'button');
  assert.equal(use.type,'button');
  assert.equal(submit.type,'submit');
  assert.equal(form.dataset.keyboardGroup,'');
  assert.equal(submit.dataset.keyboardSubmit,'');
  assert.ok(inputs.every(input=>input.dataset.keyboardField === ''));
  return {...picker,preview,reroll,use,submit,inputs,submitForm() {
    const event = new Event('submit',{cancelable:true});
    const sent = form.onsubmit(event);
    assert.equal(event.defaultPrevented,true);
    return sent;
  }};
}

function input(field,value) {
  field.value = value;
  field.dispatchEvent(new Event('input'));
}

for (const [game,kind,draw,confirm,payload,truncate] of [
  ['tier','topic','reroll','topic','word',false],
  ['hint-game','hintTopic','hintReroll','hintTopic','text',true],
  ['unanimous-game','unanimousTopic','unanimousReroll','unanimousTopic','text',false],
]) {
  test(game+' uses the single-field picker and preserves its validation and operations',async t=>{
    const requests = [];
    const picker = mount(t,game,kind,{send:(...args)=>{requests.push(args);return false;}});
    const [field] = picker.inputs;
    assert.equal(picker.preview.textContent,'候補');
    assert.equal(picker.inputs.length,1);
    assert.equal(picker.submit.disabled,true);
    assert.equal(picker.use.disabled,false);
    await picker.use.onclick();
    input(field,'   ');
    assert.equal(picker.submit.disabled,true);
    input(field,'🍎'.repeat(61));
    assert.equal(picker.submit.disabled,!truncate);
    assert.equal([...field.value].length,truncate ? 60 : 61);
    input(field,'🍎'.repeat(60));
    assert.equal(picker.submit.disabled,false);
    input(field,'  お題  ');
    await picker.reroll.onclick();
    picker.updateCandidate('次の候補');
    assert.equal(picker.preview.textContent,'次の候補');
    assert.equal(field.value,'  お題  ');
    await picker.submitForm();
    assert.deepEqual(requests,[
      [confirm,{source:'random'}],
      [draw],
      [confirm,{source:'custom',[payload]:game === 'unanimous-game' ? 'お題' : '  お題  '}],
    ]);
    assert.equal(field.value,'  お題  ');
    assert.equal(picker.submit.disabled,false);
  });
}

test('wavelength preserves the structured candidate and validates each field in code points',async t=>{
  const requests = [];
  const candidate = {topic:'スポーツの危険度',lowLabel:'低い',highLabel:'高い'};
  const picker = mount(t,'number-wavelength','wavelengthTopic',{
    candidate,send:(...args)=>{requests.push(args);return false;},
  });
  const [title,scale] = picker.preview.children;
  const [low,high] = scale.children;
  assert.deepEqual([title,low,high].map(node=>node.textContent),['スポーツの危険度','1：低い','100：高い']);
  assert.deepEqual(picker.inputs.map(field=>field.attributes.get('aria-label')),['お題','1の基準','100の基準']);
  const [topic,lowLabel,highLabel] = picker.inputs;
  input(topic,'あ'.repeat(61));
  input(lowLabel,'🍎'.repeat(21));
  assert.equal(topic.value,'あ'.repeat(60));
  assert.equal(lowLabel.value,'🍎'.repeat(20));
  assert.equal(picker.submit.disabled,true);
  assert.equal(picker.use.disabled,false);
  await picker.use.onclick();
  input(highLabel,'\u200b');
  assert.equal(picker.submit.disabled,true);
  input(highLabel,'大きい');
  assert.equal(picker.submit.disabled,false);
  picker.updateCandidate({topic:'距離',lowLabel:'近い',highLabel:'遠い'});
  assert.deepEqual([title,low,high].map(node=>node.textContent),['距離','1：近い','100：遠い']);
  await picker.submitForm();
  assert.deepEqual(requests,[
    ['wavelengthTopic',{source:'random',topic:{topic:topic.value,lowLabel:lowLabel.value,highLabel:''}}],
    ['wavelengthTopic',{source:'custom',topic:{topic:topic.value,lowLabel:lowLabel.value,highLabel:'大きい'}}],
  ]);
});

test('candidate updates leave composition intact and all three actions share a retryable lock',async t=>{
  const response = Promise.withResolvers();
  const requests = [];
  const picker = mount(t,'unanimous-game','unanimousTopic',{send:(type,fields)=>{
    requests.push([type,fields]);
    return requests.length === 1 ? response.promise : true;
  }});
  const [field] = picker.inputs;
  input(field,'変換前');
  field.dispatchEvent(new Event('compositionstart'));
  input(field,'変換中');
  picker.updateCandidate('別の候補');
  assert.equal(field.value,'変換中');
  assert.equal(picker.submit.disabled,true);
  field.dispatchEvent(Object.assign(new Event('keydown'),{key:'Enter',isComposing:true}));
  field.dispatchEvent(new Event('compositionend'));
  await picker.submitForm();
  assert.deepEqual(requests,[]);
  await new Promise(resolve=>setTimeout(resolve,0));

  const reroll = picker.reroll.onclick();
  assert.deepEqual([picker.reroll,picker.use,picker.submit].map(node=>node.disabled),[true,true,true]);
  await picker.use.onclick();
  await picker.submitForm();
  await picker.reroll.onclick();
  assert.deepEqual(requests,[['unanimousReroll',undefined]]);
  response.resolve(false);
  await reroll;
  assert.equal(field.value,'変換中');
  assert.equal(picker.submit.disabled,false);
  await picker.submitForm();
  await picker.use.onclick();
  assert.deepEqual(requests,[
    ['unanimousReroll',undefined],
    ['unanimousTopic',{source:'custom',text:'変換中'}],
  ]);
});
