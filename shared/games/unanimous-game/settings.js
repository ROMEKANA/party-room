import {TURN_SECONDS_CHOICES} from '../../core/time-settings.js';

export const UNANIMOUS_GAME = 'unanimous-game';
export const UNANIMOUS_MIN = 2;
export const UNANIMOUS_MAX = 10;
export const TEXT_LIMIT = 60;
export const MODE_LABELS = {match:'全員一致モード',distinct:'バラバラモード'};
export const UNANIMOUS_FIELDS = [
  {key:'mode',label:'ゲームモード',type:'enum',choices:Object.keys(MODE_LABELS),
    default:'match',format:mode=>MODE_LABELS[mode],group:'basic'},
  {key:'setter',label:'最初のお題決定者',type:'player',choices:({ids})=>[null,...ids],
    default:null,nullLabel:'ランダム',group:'basic'},
  {key:'seconds',label:'回答制限時間',type:'time',choices:TURN_SECONDS_CHOICES,default:60,unit:'秒',group:'basic'},
];

export function roundText(value,{multiline = false} = {}) {
  if (typeof value !== 'string') return '';
  const text = value.replace(/\r\n?/g,'\n').trim();
  const singleLine = multiline ? text.replaceAll('\n','') : text;
  return [...text].length <= TEXT_LIMIT && !/[\p{Cc}\p{Zl}\p{Zp}]/u.test(singleLine) ? text : '';
}
