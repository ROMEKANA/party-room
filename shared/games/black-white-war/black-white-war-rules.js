import {settingChoices,settingDefaults} from '../../core/settings.js';
import {RESULT_DISPLAY_MS_CHOICES,TURN_SECONDS_CHOICES} from '../../core/time-settings.js';

export const WAR_CARDS = [1,2,3,4,5,6,7,8];
export const WAR_FIELDS = [
  {key:'mode',label:'対戦モード',type:'enum',choices:['alternate','sealed'],default:'alternate',group:'basic',format:value=>value==='alternate'?'交互':'同時伏せ'},
  {key:'oppositeOnly',label:'後攻は反対色のみ',type:'boolean',choices:[false,true],default:false,group:'basic',enabledWhen:({values})=>values.mode!=='sealed'},
  {key:'seconds',label:'選択制限時間',type:'time',choices:TURN_SECONDS_CHOICES,default:20,unit:'秒',group:'basic'},
  {key:'revealMs',label:'カード公開描画時間',type:'time',choices:[500,...RESULT_DISPLAY_MS_CHOICES],default:500,unit:'ms',group:'detail'},
  {key:'judgmentMs',label:'勝敗結果表示時間',type:'time',choices:RESULT_DISPLAY_MS_CHOICES,default:1500,unit:'ms',group:'detail'},
];
export const WAR_CHOICES = Object.fromEntries(WAR_FIELDS.map(field=>[field.key,settingChoices(field)]));
export const WAR_DEFAULTS = settingDefaults(WAR_FIELDS);
export const warColor = card => card % 2 === 1 ? 'black' : 'white';
