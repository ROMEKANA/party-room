import {button,el} from '../core/dom.js';
import {trackComposition} from '../text-input.js';

const renderText = ()=>el('p');
const setText = (node,value)=>{if (node.textContent !== value) node.textContent = value;};

export function createTopicPicker({
  candidate, fields, truncate = false, validateCustom = values=>values,
  renderCandidate = renderText, updateCandidate = setText,
  onReroll, onConfirmRandom, onConfirmCustom, clearError,
}) {
  const root = el('div','topic-picker');
  const random = el('section','topic-random');
  const preview = renderCandidate();
  preview.classList.add('dialog-word');
  const controls = el('div','action-row');
  const reroll = button('引き直す',()=>run(onReroll));
  const use = button('このお題で確定',()=>run(()=>onConfirmRandom(read()),true),'primary');
  controls.append(reroll,use);
  random.append(el('h3','topic-label','用意されたお題から'),preview,controls);

  const custom = el('section','topic-custom');
  const form = el('form','input-form');
  form.dataset.keyboardGroup = '';
  const submit = el('button','primary','入力したお題で確定');
  submit.type = 'submit';
  submit.dataset.keyboardSubmit = '';
  let pending = false, confirmed = false;
  const inputs = fields.map(({key,label,limit,maxLength})=>{
    const input = el('input');
    input.type = 'text';
    input.autocomplete = 'off';
    input.setAttribute('aria-label',label);
    input.placeholder = label;
    input.dataset.keyboardField = '';
    if (maxLength != null) input.maxLength = maxLength;
    let value = '';
    const composition = trackComposition(input,changed);
    input.addEventListener('input',changed);
    function changed() {
      if (!composition.isComposing()) {
        const chars = [...input.value];
        if (truncate && chars.length > limit) input.value = chars.slice(0,limit).join('');
        value = input.value;
      }
      clearError();
      updateButtons();
    }
    return {key,input,limit,composition,read:()=>value};
  });

  const read = ()=>Object.fromEntries(inputs.map(field=>[field.key,field.read()]));
  function customValue() {
    for (const {composition,read,limit} of inputs) {
      const value = read().trim();
      if (composition.isComposing() || !value || [...value].length > limit) return null;
    }
    return validateCustom(read());
  }
  function updateButtons() {
    const locked = pending || confirmed;
    reroll.disabled = use.disabled = locked;
    submit.disabled = locked || !customValue();
  }
  async function run(action,confirming = false) {
    if (pending || confirmed) return;
    pending = true;
    clearError();
    updateButtons();
    try {
      if (await action() && confirming) confirmed = true;
    } finally {
      pending = false;
      updateButtons();
    }
  }
  form.onsubmit = event=>{
    event.preventDefault();
    if (submit.disabled || inputs.some(field=>field.composition.blocksSubmit())) return;
    const value = customValue();
    if (value) return run(()=>onConfirmCustom(value),true);
  };
  form.append(...inputs.map(({input})=>input),submit);
  custom.append(el('h3','topic-label','自分で入力'),form);
  root.append(random,custom);
  updateCandidate(preview,candidate);
  updateButtons();
  return {root,updateCandidate:value=>updateCandidate(preview,value)};
}
