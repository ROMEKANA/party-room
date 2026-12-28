import {DEFAULT_TURN_SECONDS,RESULT_DISPLAY_MS_CHOICES,TURN_SECONDS_CHOICES} from '../../core/time-settings.js';
import {settingDefaults} from '../../core/settings.js';

export const NUMBER_FIELDS = [
  {key:'handSize',label:'手札枚数',type:'integer',choices:[9,12,15],default:9,unit:'枚',group:'basic'},
  {key:'penalty',label:'重複ペナルティ',type:'integer',min:0,max:3,default:1,unit:'点',group:'basic'},
  {key:'carryExtreme',label:'最大値・最小値重複時の持ち越し',type:'boolean',default:true,group:'basic'},
  {key:'seconds',label:'選択制限時間',type:'time',choices:TURN_SECONDS_CHOICES,default:DEFAULT_TURN_SECONDS,unit:'秒',group:'basic'},
  {key:'revealMs',label:'カード公開表示時間',type:'time',choices:RESULT_DISPLAY_MS_CHOICES,default:1000,unit:'ms',group:'detail'},
  {key:'judgmentMs',label:'得点判定表示時間',type:'time',choices:RESULT_DISPLAY_MS_CHOICES,default:2000,unit:'ms',group:'detail'},
];

export const NUMBER_SETTINGS_KEY = 'numberSettings';
export const NUMBER_DEFAULTS = settingDefaults(NUMBER_FIELDS);
export const numberSettingsSummary = ({handSize,penalty,carryExtreme})=>({handSize,penalty,carryExtreme});
