import {enumChoice,toggle,timeLimit,displayTime} from '../../core/setting-presets.js';
import {RESULT_DISPLAY_MS_CHOICES} from '../../core/time-settings.js';
import {settingChoices,settingDefaults} from '../../core/settings.js';

export const WAR_CARDS = [1,2,3,4,5,6,7,8];
export const WAR_FIELDS = [
  enumChoice('mode','対戦モード',{choices:['alternate','sealed'],labels:{alternate:'交互',sealed:'同時伏せ'}}),
  toggle('oppositeOnly','後攻は反対色のみ',{choices:[false,true],enabledWhen:({values})=>values.mode!=='sealed'}),
  timeLimit('seconds','選択制限時間',{default:20}),
  displayTime('revealMs','カード公開描画時間',{choices:[500,...RESULT_DISPLAY_MS_CHOICES],default:500}),
  displayTime('judgmentMs','勝敗結果表示時間',{default:1500}),
];
export const WAR_CHOICES = Object.fromEntries(WAR_FIELDS.map(field=>[field.key,settingChoices(field)]));
export const WAR_DEFAULTS = settingDefaults(WAR_FIELDS);
export const warColor = card => card % 2 === 1 ? 'black' : 'white';
