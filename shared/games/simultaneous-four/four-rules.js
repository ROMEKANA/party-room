import {integerRange,timeLimit,displayTime} from '../../core/setting-presets.js';
import {settingChoices,settingDefaults} from '../../core/settings.js';

export const FOUR_FIELDS = [
  integerRange('size','盤面サイズ',{choices:[6,7,8,9],default:7,format:value=>value+'×'+value}),
  {key:'starter',label:'開始プレイヤー',type:'player',choices:({ids})=>ids,group:'basic'},
  timeLimit('seconds','選択制限時間'),
  displayTime('dropMs','1コマの落下時間',{choices:[300,400,500,600,700,800,900,1000],default:500}),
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
