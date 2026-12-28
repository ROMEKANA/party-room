import {settingDefaults} from './settings.js';
import {integerRange} from './setting-presets.js';

export const ROOM_SETTINGS = [
  integerRange('historyMinutes','対戦履歴の保存期間',{wireKey:'minutes',
    choices:[30,60,120,180,300,1440],default:120,duringPlay:true,group:'common',
    format:minutes=>minutes===30?'30分':minutes===1440?'1日':minutes/60+'時間',
    error:'履歴の保存期間が無効です。'}),
  integerRange('readyMs','ターン開始前の通信猶予',{unit:'ms',
    min:500,max:3000,step:250,default:1000,group:'common'}),
  integerRange('graceMs','ターン終了時の通信猶予',{unit:'ms',
    min:400,max:2000,step:200,default:800,group:'common'}),
];

export const ROOM_DEFAULTS = settingDefaults(ROOM_SETTINGS);
