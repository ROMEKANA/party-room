import {playerChoice,timeLimit,toggle} from '../../core/setting-presets.js';

export const PERSONAL_QUIZ = 'personal-quiz';
export const QUIZ_META = {title:'個人クイズ',min:3,max:10};
export const TOPIC_LIMIT = 60;
export const ANSWER_LIMIT = 20;
export const QUIZ_FIELDS = [
  playerChoice('nominatedParent','次の親',{nullLabel:'自動'}),
  playerChoice('nominatedSetter','次のお題決定者',{
    nullLabel:'自動',
    choices:({ids,values})=>values.nominatedParent === null ? [null] : [null,...ids.filter(id=>id !== values.nominatedParent)],
    enabledWhen:({values})=>values.nominatedParent !== null,
  }),
  timeLimit('seconds','回答制限時間',{default:60}),
  toggle('setterAnswers','お題決定者の回答参加',{default:true}),
];

export const answering = phase=>['prepare','select','closing'].includes(phase);

export function quizText(value,limit) {
  if (typeof value !== 'string') return '';
  const text = value.trim();
  return [...text].length <= limit && !/[\p{Cc}\p{Zl}\p{Zp}]/u.test(text) &&
    /[^\s\p{Default_Ignorable_Code_Point}\u115f\u1160\u3164\uffa0\u2800]/u.test(text) ? text : '';
}
