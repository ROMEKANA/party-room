import test from 'node:test';
import assert from 'node:assert/strict';
import {formatSetting,restoreDeclaredSettings,settingChoices,validSetting} from '../shared/core/settings.js';
import {DEFAULT_TURN_SECONDS,RESULT_DISPLAY_MS_CHOICES,TURN_SECONDS_CHOICES} from '../shared/core/time-settings.js';
import {cardCount,displayTime,enumChoice,integerRange,lives,percentage,playerChoice,timeLimit,toggle} from '../shared/core/setting-presets.js';

test('setting presets generate the normal defaults, groups, choices and labels',()=>{
  const range = (min,max,step = 1)=>Array.from({length:(max-min)/step+1},(_,index)=>min+index*step);
  const ctx = {ids:['A','B']};
  const cases = [
    [timeLimit('choice','制限時間'),DEFAULT_TURN_SECONDS,TURN_SECONDS_CHOICES,'10秒','basic'],
    [displayTime('choice','結果時間'),1000,RESULT_DISPLAY_MS_CHOICES,'1000ms','detail'],
    [toggle('choice','表示'),false,[true,false],'OFF','basic'],
    [integerRange('choice','人数'),1,range(1,10),'1','basic'],
    [enumChoice('choice','モード',{choices:['fast','slow'],labels:{fast:'速い',slow:'遅い'}}),'fast',['fast','slow'],'速い','basic'],
    [playerChoice('choice','お題決定者'),null,[null,'A','B'],'ランダム','basic'],
    [lives('choice','ライフ'),3,range(1,30),'3','basic'],
    [percentage('choice','割合'),70,range(0,100,10),'70%','basic'],
    [cardCount('choice','枚数'),3,range(1,10),'3枚','basic'],
  ];
  for (const [field,expected,choices,label,group] of cases) {
    assert.equal(field.key,'choice');
    assert.equal(field.default,expected);
    assert.equal(field.group,group);
    assert.deepEqual(settingChoices(field,ctx),choices);
    assert.equal(formatSetting(field,expected,ctx),label);
    assert.ok(validSetting(field,expected,ctx));
  }
  assert.equal(formatSetting(timeLimit('seconds','制限時間'),null),'なし');
});

test('options preserve explicit choices, labels, restrictions and field identity',()=>{
  const choices = [15,30,60,90,120,null];
  const field = timeLimit('seconds','公開制限時間',{default:null,choices,min:5,max:15,
    group:'detail',unit:'s',nullLabel:'無制限',type:'integer',key:'different',label:'different'});
  assert.deepEqual(settingChoices(field),choices);
  assert.equal(field.key,'seconds');
  assert.equal(field.type,'time');
  assert.equal(field.label,'公開制限時間');
  assert.equal(field.group,'detail');
  assert.ok(validSetting(field,null));
  assert.equal(formatSetting(field,60),'60s');
  assert.equal(formatSetting(field,null),'無制限');
  const conditional = integerRange('value','値',{choices:[1,2],format:value=>'値 '+value,
    visibleWhen:({show})=>show,enabledWhen:({editable})=>editable,validate:(_,context)=>context.accept});
  assert.equal(formatSetting(conditional,2),'値 2');
  assert.equal(conditional.visibleWhen({show:true}),true);
  assert.equal(conditional.enabledWhen({editable:false}),false);
  assert.deepEqual(restoreDeclaredSettings([conditional],{value:2},{accept:false}),{value:1});
});

test('preset arrays and nested options are independent',()=>{
  const options = {choices:['a','b'],labels:{a:'A',b:'B'},presentation:{details:[{unit:'件'}]}};
  const first = enumChoice('a','A',options);
  const second = enumChoice('b','B',options);
  first.choices.pop();
  first.labels.b = 'changed';
  first.presentation.details[0].unit = '枚';
  assert.deepEqual(second.choices,['a','b']);
  assert.equal(formatSetting(second,'b'),'B');
  assert.equal(options.presentation.details[0].unit,'件');
  assert.equal(second.presentation.details[0].unit,'件');
  timeLimit('seconds','時間').choices.shift();
  assert.equal(timeLimit('seconds','時間').choices[0],1);
  assert.equal(TURN_SECONDS_CHOICES[0],1);
  const nominees = [null,...options.choices];
  const dynamic = playerChoice('player','指名',{choices:()=>nominees});
  settingChoices(dynamic,{}).pop();
  assert.deepEqual(settingChoices(dynamic,{}),[null,'a','b']);
});

test('invalid defaults fail against static or live contextual choices',()=>{
  assert.throws(()=>integerRange('value','値',{min:2}),RangeError);
  assert.throws(()=>timeLimit('seconds','時間',{choices:[15,30]}),RangeError);
  assert.throws(()=>enumChoice('mode','モード'),TypeError);
  assert.throws(()=>enumChoice('mode','モード',{choices:()=>['a']}),RangeError);
  assert.equal(enumChoice('mode','モード',{choices:[null,'a']}).default,'a');
  const nominee = playerChoice('player','指名',{default:'A',choices:({ids})=>ids});
  assert.deepEqual(settingChoices(nominee,{ids:['A','B']}),['A','B']);
  assert.throws(()=>settingChoices(nominee,{ids:['B']}),RangeError);
});
