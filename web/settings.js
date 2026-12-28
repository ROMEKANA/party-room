import {el} from './core/dom.js';

export function setting(title,key,options,selected,editable,send,read = ()=>({selected,editable})) {
  const label = el('label','setting-row',title);
  const select = el('select');
  for (const [index,[value,caption]] of options.entries()) {
    const option = el('option','',caption);
    option.value = String(index);
    option.selected = value === selected;
    select.append(option);
  }
  select.disabled = !editable;
  select.onchange = async () => {
    const value = options[select.selectedIndex][0];
    select.disabled = true;
    let accepted;
    try {
      accepted = await send('settings',{settings:{[key]:value}});
    } finally {
      if (!accepted && select.isConnected) {
        const current = read();
        select.selectedIndex = options.findIndex(option=>option[0] === current.selected);
        select.disabled = !current.editable;
      }
    }
  };
  label.append(select);
  return label;
}
