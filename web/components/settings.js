import {el} from '../core/dom.js';
import {setting} from '../settings.js';
import {formatSetting,settingChoices} from '../../shared/core/settings.js';

export function renderSettingRows(root,fields,{group,read,send,context = {}}) {
  const {values,host,playing} = read();
  const view = {...context,values};
  for (const field of fields) {
    if (field.group !== group || field.visibleWhen && !field.visibleWhen(view)) continue;
    const choices = settingChoices(field,view);
    const options = choices.map(value=>[value,formatSetting(field,value,view)]);
    const enabled = current=>current.host && (!current.playing || field.duringPlay) &&
      Boolean(options.length) && (!field.enabledWhen || field.enabledWhen({...context,values:current.values}));
    const selected = values[field.key];
    root.append(setting(field.label,field.key,options,selected,enabled({values,host,playing}),
      (_,payload)=>send(payload.settings),()=>{
        const current = read();
        return {selected:current.values[field.key],editable:enabled(current)};
      }));
    if (field.help) root.append(el('p','dialog-copy',field.help));
  }
}
