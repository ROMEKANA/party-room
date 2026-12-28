import {settingChoices,settingDefaults} from '../../core/settings.js';
import {DEFAULT_TURN_SECONDS,TURN_SECONDS_CHOICES} from '../../core/time-settings.js';

export const FOUR_FIELDS = [
  {key:'size',label:'盤面サイズ',type:'integer',choices:[6,7,8,9],default:7,group:'basic',format:value=>value+'×'+value},
  {key:'starter',label:'開始プレイヤー',type:'player',choices:({ids})=>ids,group:'basic'},
  {key:'seconds',label:'選択制限時間',type:'time',choices:TURN_SECONDS_CHOICES,default:DEFAULT_TURN_SECONDS,unit:'秒',group:'basic'},
  {key:'dropMs',label:'1コマの落下時間',type:'time',choices:[300,400,500,600,700,800,900,1000],default:500,unit:'ms',group:'detail'},
];
const stored = FOUR_FIELDS.filter(field=>Object.hasOwn(field,'default'));
export const FOUR_CHOICES = Object.fromEntries(stored.map(field=>[field.key,settingChoices(field)]));
export const FOUR_DEFAULTS = settingDefaults(stored);

export const FOUR_COLORS = {
  blue:{label:'青',color:'#175bcc',ink:'#fff'},
  red:{label:'赤',color:'#d12d47',ink:'#fff'},
  green:{label:'緑',color:'#11804d',ink:'#fff'},
  yellow:{label:'黄',color:'#ffcf32',ink:'#242006'},
};
