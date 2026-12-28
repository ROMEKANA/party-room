import {TURN_SECONDS_CHOICES} from '../../core/time-settings.js';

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
  {key:'mode',label:'ゲームモード',type:'enum',choices:Object.keys(MODE_LABELS),
    default:'topic',format:value=>MODE_LABELS[value],group:'basic'},
  {key:'lifeMode',label:'ライフ方式',type:'enum',choices:Object.keys(LIFE_LABELS),
    default:'challenge',format:value=>LIFE_LABELS[value],group:'basic'},
  {key:'lives',label:'ライフ',type:'integer',min:1,max:10,default:3,group:'basic'},
  {key:'cardsPerPlayer',label:'1人あたりの枚数',type:'integer',min:1,max:3,default:1,unit:'枚',group:'basic'},
  {key:'setter',label:'最初のお題決定者',type:'player',choices:({ids})=>[null,...ids],
    default:null,nullLabel:'ランダム',visibleWhen:topicOnly,group:'basic'},
  {key:'answerSeconds',label:'回答制限時間（1枚あたり）',type:'time',choices:TURN_SECONDS_CHOICES,
    default:60,unit:'秒',visibleWhen:topicOnly,group:'basic'},
  {key:'revealSeconds',label:'公開制限時間（1枚ごと）',type:'time',choices:TURN_SECONDS_CHOICES,
    default:60,unit:'秒',group:'basic'},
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
