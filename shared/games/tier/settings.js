import {settingDefaults} from '../../core/settings.js';

export const MODES = {1:'みんなでtier表', 2:'tier並び当て', 3:'tierお題当て', 4:'全員一致モード'};

const choices = (key,label,type,options,value)=>({
  key,label,type,group:'basic',default:value,choices:options.map(([id])=>id),
  format:id=>options.find(([value])=>value===id)?.[1],
});
const number = (key,label,max,value,step=1,unit='')=>({
  key,label,type:'integer',group:'basic',min:step,max,step,unit,default:value,
});
const toggle = (key,label,value,order=[false,true])=>({
  key,label,type:'boolean',group:'basic',default:value,choices:order,
});
const person = (key,label)=>({
  key,label,type:'player',group:'basic',default:null,nullLabel:'ランダム',
  choices:({ids})=>[null,...ids],
});

export const TIER_SETTINGS = [
  choices('mode','モード','integer',Object.entries(MODES).map(([id,label])=>[Number(id),label]),1),
  choices('difficulty','難易度','enum',[['easy','簡単・3段階'],['normal','普通・5段階'],['hard','難しい・7段階']],'normal'),
  number('cardsPerPlayer','1人あたりの枚数',10,3),
  choices('randomMode','Tier抽選','enum',[['random','完全ランダム'],['balanced','できるだけ均等'],['centerWeighted','真ん中多め']],'balanced'),
  toggle('edgePrerequisites','端Tierの出現順を制限',true,[true,false]),
  number('mode1Lives','ライフ',30,3),
  choices('mode1Wrong','不正解時','enum',[['reveal','正解を公開'],['retry','同じカードで再挑戦']],'reveal'),
  toggle('mode1Scoring','得点',false),
  toggle('mode1ConfirmTurn','手番開始時に確認ダイアログを表示',false),
  choices('mode2Rule','勝利条件','enum',[['accuracy','正答率モード'],['perfect','完全モード']],'accuracy'),
  number('mode2Attempts','挑戦回数',10,3),
  number('mode2Target','目標正答率',100,70,10,'%'),
  toggle('mode2ShowAuthors','親にカードの記入者を表示',false,[true,false]),
  toggle('mode3ShowAuthors','親にカードの記入者を表示',false,[true,false]),
  toggle('mode4ShowAuthors','カードの投稿者を表示する',false),
  toggle('peekBoardWhileTyping','入力中にTier表を確認',true,[true,false]),
  person('nominatedParent','次の親'),
  person('nominatedMode1Setter','次のお題担当'),
  person('nominatedSetter','次のお題担当'),
];
export const TIER_SETTING_BY_KEY = Object.fromEntries(TIER_SETTINGS.map(field=>[field.key,field]));
export const DEFAULTS = settingDefaults(TIER_SETTINGS);
