import {toggle,timeLimit,integerRange} from '../../core/setting-presets.js';
import {settingDefaults} from '../../core/settings.js';

export const WOLF_MIN = 4;
export const WOLF_MAX = 10;

export const WOLF_TEAMS = {citizen:'市民陣営',wolf:'人狼陣営',teruteru:'てるてる陣営'};

export const WOLF_ROLES = {
  citizen:{name:'市民',team:'citizen',rule:'議論と投票で人狼を探します。'},
  wolf:{name:'人狼',team:'wolf',wolf:true,black:true,action:'attack',rule:'仲間の名前を知り、夜の襲撃先を選びます。'},
  seer:{name:'占い師',team:'citizen',action:'divine',rule:'夜に1人を占い、直ちに判定を確認できます。'},
  madman:{name:'狂人',team:'wolf',rule:'人狼陣営です。議論と投票で人狼を助けます。'},
  knight:{name:'騎士',team:'citizen',action:'guard',rule:'夜に1人を護衛します。護衛先が狙われた場合は襲撃を防ぎます。'},
  falseSeer:{name:'勘違い占い師',apparent:'seer',team:'citizen',action:'divine',rule:'自分には占い師と表示されます。通常占いの判定は白黒それぞれ50％です。'},
  worker:{name:'社畜',team:'citizen',action:'work',rule:'直接襲撃では死亡しません。仕事先が護衛されず襲撃されると巻き込まれます。'},
  medium:{name:'霊媒師',team:'citizen',rule:'翌朝に直前の処刑者の人狼判定を確認できます。'},
  teruteru:{name:'てるてる',team:'teruteru',rule:'昼に処刑されると、他陣営に優先して勝利します。'},
  falseWolf:{name:'勘違い人狼',apparent:'wolf',team:'citizen',action:'attack',rule:'自分には人狼と表示されます。襲撃先を選べますが集計には入りません。'},
  fugitive:{name:'逃亡者',team:'citizen',action:'escape',rule:'直接襲撃では死亡しません。逃亡先が人狼か、護衛されず襲撃されると死亡します。'},
  streamer:{name:'配信者',team:'citizen',rule:'生きている昼には全員に「動画がアップされました」と表示されます。'},
  betrayer:{name:'背信者',team:'wolf',rule:'人狼陣営で、生存している人狼の名前を確認できます。'},
  fakeWolf:{name:'裏切り人狼',team:'citizen',black:true,action:'guard',rule:'夜に1人を護衛します。占いと霊媒の判定では人狼です。'},
};

const phaseTiming = {choices:[5,10,15,20,30,45,60,90,120,180,240,300,420,600,null],
  group:'timing',nullLabel:'制限時間なし'};
const winPoints = {min:0,max:20,group:'detail',unit:'点'};

export const WOLF_FIELDS = [
  toggle('firstAttack','初夜の襲撃'),
  toggle('firstDivine','初夜占い',{default:true}),
  toggle('firstWhite','初夜の白出し'),
  toggle('firstExecution','初日の処刑'),
  toggle('revote','同数投票時に再投票',{default:true}),
  toggle('skipTie','同数投票時に処刑スキップ',{default:true}),
  toggle('revealDead','死亡時の役職公開'),
  toggle('publicVotes','投票詳細の公開',{default:true}),
  timeLimit('discussionSeconds','昼の議論時間',{...phaseTiming,default:180}),
  timeLimit('voteSeconds','昼の投票時間',{...phaseTiming,default:30}),
  timeLimit('nightSeconds','夜の行動時間',{...phaseTiming,default:60}),
  timeLimit('resultSeconds','投票結果表示時間',{choices:[3,5,8,10,15,20,30,45,60,null],
    nullLabel:'制限時間なし',group:'detail'}),
  integerRange('citizenPoints','市民陣営の勝利得点',{...winPoints,default:3}),
  integerRange('wolfPoints','人狼陣営の勝利得点',{...winPoints,default:5}),
  integerRange('teruteruPoints','てるてる陣営の勝利得点',{...winPoints,default:7}),
];
export const WOLF_FIELD_BY_KEY = Object.fromEntries(WOLF_FIELDS.map(field=>[field.key,field]));
export const WOLF_SWITCHES = Object.fromEntries(WOLF_FIELDS.filter(field=>field.group==='basic').map(({key,label})=>[key,label]));
export const WOLF_TIME_LABELS = Object.fromEntries(WOLF_FIELDS.filter(field=>field.group==='timing').map(({key,label})=>[key,label]));
export const WOLF_CHOICES = Object.fromEntries(WOLF_FIELDS.filter(field=>field.type!=='boolean')
  .map(field=>[field.key,field.choices ?? Array.from({length:field.max-field.min+1},(_,i)=>field.min+i)]));
export const WOLF_DEFAULTS = {...settingDefaults(WOLF_FIELDS),roles:{wolf:1,seer:1}};
export const wolfRoleCount = roles => Object.entries(roles).reduce((n,[role,count])=>n+(role==='citizen'?0:count),0);
export const WOLF_ACTION_LABELS = {suspect:'怪しむ',attack:'襲撃する',divine:'占う',guard:'守る',work:'仕事をする',escape:'逃げる'};
export const WOLF_ACTION_TEXT = {
  suspect:'怪しいと思う人を選んでください',attack:'襲撃先を選んでください',divine:'占う相手を選んでください',
  guard:'護衛先を選んでください',work:'仕事をする家を選んでください',escape:'逃げる家を選んでください',
};

const numerals = ['零','一','二','三','四','五','六','七','八','九','十'];
export const wolfNight = n => '第'+(numerals[n] ?? n)+'夜';
export const wolfDay = n => '第'+(numerals[n] ?? n)+'日';
