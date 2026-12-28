import {timeLimit,playerChoice} from '../../core/setting-presets.js';
import {TURN_SECONDS_CHOICES} from '../../core/time-settings.js';
import {settingDefaults,restoreDeclaredSettings} from '../../core/settings.js';

export const HINT_MIN_PLAYERS = 3;
export const HINT_MAX_LENGTH = 20;
export const HINT_TOPIC_MAX_LENGTH = 60;
export const HINT_SECONDS = TURN_SECONDS_CHOICES;
export const HINT_FIELDS = [
  timeLimit('seconds','ヒント記入制限時間',{default:60}),
  timeLimit('answerSeconds','回答制限時間',{default:60}),
  playerChoice('answerer','次の回答者',{nullLabel:'自動'}),
  playerChoice('setter','次のお題決定者',{nullLabel:'自動',
    choices:({ids,values})=>[null,...(values.answerer ? ids.filter(id=>id!==values.answerer) : [])],
    enabledWhen:({values})=>Boolean(values.answerer)}),
];
export const HINT_SETTINGS = settingDefaults(HINT_FIELDS);

export function hintText(value,max) {
  const text = typeof value === 'string' ? value.trim() : '';
  return [...text].length <= max && !/[\p{Cc}\p{Zl}\p{Zp}]/u.test(text) ? text : '';
}

export function hintAnswerSeconds(settings) {
  return HINT_SECONDS.includes(settings?.answerSeconds) ? settings.answerSeconds : HINT_SETTINGS.answerSeconds;
}

export function hintSettingsFor(saved,ids) {
  return restoreDeclaredSettings(HINT_FIELDS,saved,{ids});
}
