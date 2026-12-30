import {displayTime,enumChoice,playerChoice,timeLimit} from '../../core/setting-presets.js';

export const UNANIMOUS_GAME = 'unanimous-game';
export const UNANIMOUS_MIN = 2;
export const UNANIMOUS_MAX = 10;
export const TEXT_LIMIT = 60;
export const MODE_LABELS = {match:'全員一致モード',distinct:'バラバラモード'};
export const DEFAULT_FLIP_MS = 240;
export const UNANIMOUS_FIELDS = [
  enumChoice('mode','ゲームモード',{choices:Object.keys(MODE_LABELS),labels:MODE_LABELS}),
  playerChoice('setter','最初のお題決定者'),
  timeLimit('seconds','回答制限時間',{default:60}),
  displayTime('flipMs','演出時間',{choices:[120,180,240,300,360],default:DEFAULT_FLIP_MS}),
];

export function roundText(value,{multiline = false} = {}) {
  if (typeof value !== 'string') return '';
  const text = value.replace(/\r\n?/g,'\n').trim();
  const singleLine = multiline ? text.replaceAll('\n','') : text;
  return [...text].length <= TEXT_LIMIT && !/[\p{Cc}\p{Zl}\p{Zp}]/u.test(singleLine) ? text : '';
}
