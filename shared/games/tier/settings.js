import {integerRange,enumChoice,cardCount,toggle,lives,percentage,playerChoice} from '../../core/setting-presets.js';
import {settingDefaults} from '../../core/settings.js';

export const MODES = {1:'みんなでtier表', 2:'tier並び当て', 3:'tierお題当て', 4:'全員一致モード'};

export const TIER_SETTINGS = [
  integerRange('mode','モード',{choices:Object.keys(MODES).map(Number),labels:MODES}),
  enumChoice('difficulty','難易度',{choices:['easy','normal','hard'],default:'normal',
    labels:{easy:'簡単・3段階',normal:'普通・5段階',hard:'難しい・7段階'}}),
  cardCount('cardsPerPlayer','1人あたりの枚数',{unit:''}),
  enumChoice('randomMode','Tier抽選',{choices:['random','balanced','centerWeighted'],default:'balanced',
    labels:{random:'完全ランダム',balanced:'できるだけ均等',centerWeighted:'真ん中多め'}}),
  toggle('edgePrerequisites','端Tierの出現順を制限',{default:true}),
  lives('mode1Lives','ライフ'),
  enumChoice('mode1Wrong','不正解時',{choices:['reveal','retry'],labels:{reveal:'正解を公開',retry:'同じカードで再挑戦'}}),
  toggle('mode1Scoring','得点',{choices:[false,true]}),
  toggle('mode1ConfirmTurn','手番開始時に確認ダイアログを表示',{choices:[false,true]}),
  enumChoice('mode2Rule','勝利条件',{choices:['accuracy','perfect'],labels:{accuracy:'正答率モード',perfect:'完全モード'}}),
  integerRange('mode2Attempts','挑戦回数',{default:3}),
  percentage('mode2Target','目標正答率',{min:10}),
  toggle('mode2ShowAuthors','親にカードの記入者を表示'),
  toggle('mode3ShowAuthors','親にカードの記入者を表示'),
  toggle('mode4ShowAuthors','カードの投稿者を表示する',{choices:[false,true]}),
  toggle('peekBoardWhileTyping','入力中にTier表を確認',{default:true}),
  playerChoice('nominatedParent','次の親'),
  playerChoice('nominatedMode1Setter','次のお題担当'),
  playerChoice('nominatedSetter','次のお題担当'),
];
export const TIER_SETTING_BY_KEY = Object.fromEntries(TIER_SETTINGS.map(field=>[field.key,field]));
export const DEFAULTS = settingDefaults(TIER_SETTINGS);
