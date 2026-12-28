import {validSetting} from './settings.js';

export const TURN_SECONDS_CHOICES = [1,3,5,10,15,20,30,45,60,null];
export const DEFAULT_TURN_SECONDS = 10;
export const RESULT_DISPLAY_MS_CHOICES = [750,1000,1250,1500,1750,2000,2250,2500,2750,3000];

function copy(value) {
  if (Array.isArray(value)) return value.map(copy);
  if (value && Object.getPrototypeOf(value) === Object.prototype) {
    return Object.fromEntries(Object.entries(value).map(([key,item])=>[key,copy(item)]));
  }
  return value;
}

function preset(type,key,label,defaults,options) {
  const field = {...copy({...defaults,...options}),type,key,label};
  const checkDefault = choices => {
    if (field.default === undefined || !validSetting(choices ? {...field,choices} : field,field.default)) {
      throw new RangeError('設定の既定値が選択肢にありません: '+key);
    }
  };
  if (typeof field.choices === 'function') {
    if (field.default === undefined) throw new RangeError('動的な選択肢には既定値が必要です: '+key);
    const choicesFor = field.choices;
    field.choices = context=>{
      const choices = copy(choicesFor(context));
      checkDefault(choices);
      return choices;
    };
  } else checkDefault();
  return field;
}

export function timeLimit(key,label,options = {}) {
  return preset('time',key,label,{choices:TURN_SECONDS_CHOICES,default:DEFAULT_TURN_SECONDS,unit:'秒',nullLabel:'なし',group:'basic'},options);
}

export function displayTime(key,label,options = {}) {
  return preset('time',key,label,{choices:RESULT_DISPLAY_MS_CHOICES,default:1000,unit:'ms',group:'detail'},options);
}

export function toggle(key,label,options = {}) {
  return preset('boolean',key,label,{choices:[true,false],default:false,group:'basic'},options);
}

export function integerRange(key,label,options = {}) {
  return preset('integer',key,label,{min:1,max:10,step:1,default:1,group:'basic'},options);
}

export function enumChoice(key,label,options = {}) {
  const {choices,nullable} = options;
  if (!Array.isArray(choices) && typeof choices !== 'function') {
    throw new TypeError('列挙型には選択肢が必要です: '+key);
  }
  const first = Array.isArray(choices) ? choices.find(value=>value !== undefined && (nullable || value !== null)) : undefined;
  return preset('enum',key,label,{default:first,group:'basic'},options);
}

export function playerChoice(key,label,options = {}) {
  return preset('player',key,label,{choices:({ids})=>[null,...ids],default:null,nullLabel:'ランダム',group:'basic'},options);
}

export function lives(key,label,options = {}) {
  return integerRange(key,label,{max:30,default:3,...options});
}

export function percentage(key,label,options = {}) {
  return integerRange(key,label,{min:0,max:100,step:10,default:70,unit:'%',...options});
}

export function cardCount(key,label,options = {}) {
  return integerRange(key,label,{default:3,unit:'枚',...options});
}
