import {enumChoice,lives,cardCount,playerChoice,timeLimit} from '../../core/setting-presets.js';

export const NUMBER_WAVELENGTH = 'number-wavelength';
export const WAVELENGTH_META = {title:'数字波長合わせゲーム',min:2,max:10};
export const MODE_LABELS = {topic:'お題モード',telepathy:'テレパシーモード'};
export const LIFE_LABELS = {challenge:'チャレンジモード',endless:'エンドレスモード'};
export const ANSWER_LIMIT = 20;
export const TOPIC_FIELDS = [
  {key:'topic',label:'お題',limit:60},
  {key:'lowLabel',label:'1の基準',limit:20},
  {key:'highLabel',label:'100の基準',limit:20},
];

const topicOnly = ({values})=>values.mode === 'topic';
export const WAVELENGTH_FIELDS = [
  enumChoice('mode','ゲームモード',{choices:Object.keys(MODE_LABELS),labels:MODE_LABELS}),
  enumChoice('lifeMode','ライフ方式',{choices:Object.keys(LIFE_LABELS),labels:LIFE_LABELS}),
  lives('lives','ライフ',{max:10}),
  cardCount('cardsPerPlayer','1人あたりの枚数',{max:3,default:1}),
  playerChoice('setter','最初のお題決定者',{visibleWhen:topicOnly}),
  timeLimit('answerSeconds','回答制限時間（1枚あたり）',{default:60,visibleWhen:topicOnly}),
  timeLimit('revealSeconds','公開制限時間（1枚ごと）',{default:60}),
];

export function cardText(value,limit = ANSWER_LIMIT) {
  if (typeof value !== 'string') return null;
  const text = value.trim();
  return [...text].length <= limit &&
    /[^\s\p{Default_Ignorable_Code_Point}\u115f\u1160\u3164\uffa0\u2800]/u.test(text) ? text : null;
}

export function checkedTopic(value) {
  const entries = TOPIC_FIELDS.map(({key,limit})=>[key,cardText(value?.[key],limit)]);
  return entries.every(([,text])=>text) ? Object.fromEntries(entries) : null;
}
