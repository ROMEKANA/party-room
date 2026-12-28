import {cardCount,integerRange,toggle,timeLimit,displayTime} from '../../core/setting-presets.js';
import {settingDefaults} from '../../core/settings.js';

export const NUMBER_FIELDS = [
  cardCount('handSize','手札枚数',{choices:[9,12,15],default:9}),
  integerRange('penalty','重複ペナルティ',{min:0,max:3,unit:'点'}),
  toggle('carryExtreme','最大値・最小値重複時の持ち越し',{default:true}),
  timeLimit('seconds','選択制限時間'),
  displayTime('revealMs','カード公開表示時間'),
  displayTime('judgmentMs','得点判定表示時間',{default:2000}),
];

export const NUMBER_SETTINGS_KEY = 'numberSettings';
export const NUMBER_DEFAULTS = settingDefaults(NUMBER_FIELDS);
export const numberSettingsSummary = ({handSize,penalty,carryExtreme})=>({handSize,penalty,carryExtreme});
