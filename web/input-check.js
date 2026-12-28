import {button,el} from './core/dom.js';
import {trackComposition} from './text-input.js';

export function canOpenInputTest(state) {
  return Boolean(state?.me && state.me === state.host && !state.game && !state.playing);
}

export function showInputTest(root,onBack) {
  const head = el('div','input-test-head');
  const title = el('h1','','入力テスト');
  title.tabIndex = -1;
  head.append(title,button('ロビーに戻る',onBack));
  const result = el('output','input-test-result','');
  result.setAttribute('aria-label','確定結果');
  result.setAttribute('aria-live','polite');
  const forms = el('div','input-test-forms');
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
  }
  example('input-test-line','1行入力');
  example('input-test-other','切り替え用の入力欄',false,false);
  example('input-test-notes','複数行入力',true);
  const clear = button('リセット',()=>{
    for (const form of forms.children) form.reset();
    result.textContent = '';
  });
  const summary = el('div','input-test-summary');
  summary.append(el('h2','','確定結果'),result,clear);
  root.replaceChildren(head,summary,forms);
  root.hidden = false;
  title.focus({preventScroll:true});
}
