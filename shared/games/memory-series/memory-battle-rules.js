import {settingChoices,settingDefaults} from '../../core/settings.js';
import {RESULT_DISPLAY_MS_CHOICES,TURN_SECONDS_CHOICES} from '../../core/time-settings.js';

const sizeNames = {4:'小',5:'中',6:'大'};
export const MEMORY_FIELDS = [
  {key:'size',label:'盤面サイズ',type:'integer',choices:[4,5,6],default:5,group:'basic',format:v=>sizeNames[v]+'（'+v+'×'+v+'）'},
  {key:'hp',label:'初期HP',type:'integer',min:50,max:500,step:50,default:100,group:'basic'},
  {key:'seconds',label:'制限時間',type:'time',choices:TURN_SECONDS_CHOICES,default:30,unit:'秒',nullLabel:'制限なし',group:'basic'},
  {key:'chain',label:'連続めくり',type:'boolean',default:true,group:'basic'},
  {key:'traps',label:'トラップ',type:'boolean',default:true,group:'basic'},
  {key:'trapDamage',label:'トラップダメージ',type:'integer',min:0,max:100,step:10,default:20,group:'basic',
    visibleWhen:({values,advanced})=>values.traps || advanced},
  {key:'distribution',label:'カードの出現率',type:'enum',choices:['weighted','uniform'],default:'weighted',group:'detail',format:v=>v==='weighted'?'低ダメージ多め':'均等'},
  {key:'dealMs',label:'最初の配布',type:'time',choices:[300,450,650,850,1050],default:650,unit:'ms',group:'detail'},
  {key:'flipMs',label:'めくる・裏に戻す',type:'time',choices:[120,180,240,300,360],default:240,unit:'ms',group:'detail'},
  {key:'revealMs',label:'2枚目・トラップの結果表示',type:'time',choices:RESULT_DISPLAY_MS_CHOICES,default:1000,unit:'ms',group:'detail'},
];
export const MEMORY_DEFAULTS = settingDefaults(MEMORY_FIELDS);
export const ADVANCED_MEMORY_DEFAULTS = {...MEMORY_DEFAULTS,hp:150};

export const MEMORY_BONUSES = {
  10:{name:'透視',description:'カード1枚を自分だけ確認できる。',prompt:'確認するカードを選んでください'},
  20:{name:'除外',description:'カード1枚を公開し、新しいカードに入れ替える。',prompt:'入れ替えるカードを選んでください'},
  30:{name:'バリア',description:'次の自分の手番終了まで、ダメージを1回無効化する。'},
  40:{name:'回復',description:'自分のHPを40回復する（最大HPまで）。'},
  50:{name:'位置交換',description:'カード2枚の位置をこっそり入れ替える。',prompt:'交換するカードを2枚選んでください'},
  60:{name:'追加めくり',description:'次の挑戦でペアがそろわなければ、3枚目をめくれる。'},
  70:{name:'トラップ設置',description:'カード1枚をトラップに変える。',prompt:'トラップに変えるカードを選んでください'},
  80:{name:'トラップ全解除',description:'盤面のすべてのトラップを解除する。'},
  90:{name:'シャッフル',description:'トラップを含む盤面全体をシャッフルする。'},
  100:{name:'特殊勝利',description:'追加で1枚めくり、100なら即勝利する。',prompt:'特殊勝利を判定するカードを選んでください'},
};

export const MEMORY_CHOICES = Object.fromEntries(MEMORY_FIELDS.map(field=>[field.key,settingChoices(field)]));

export const MEMORY_CARDS = [
  {value:10, weight:15, color:'#DC2626'},
  {value:20, weight:14, color:'#EC4899'},
  {value:30, weight:13, color:'#EA580C'},
  {value:40, weight:12, color:'#CA8A04'},
  {value:50, weight:11, color:'#65A30D'},
  {value:60, weight:9, color:'#059669'},
  {value:70, weight:8, color:'#0891B2'},
  {value:80, weight:7, color:'#2563EB'},
  {value:90, weight:6, color:'#9333EA'},
  {value:100, weight:5, color:'#D4AF37'},
];

export const MEMORY_TRAP = 'trap';
