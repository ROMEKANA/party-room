import test from 'node:test';
import assert from 'node:assert/strict';
import {keyboardBaseline,keyboardVisible,trackComposition,visibleViewportBounds} from '../web/text-input.js';
import {canOpenInputTest} from '../web/input-check.js';

const focused = {touch:true,focused:true};
const view = height=>({height,scale:1});

test('keyboard detection uses viewport contraction, touch capability and editable focus',()=>{
  assert.equal(keyboardVisible(view(500),780,focused),true);
  assert.equal(keyboardVisible(view(720),780,focused),false);
  assert.equal(keyboardVisible(view(500),780,{...focused,focused:false}),false);
  assert.equal(keyboardVisible(view(500),780,{...focused,touch:false}),false);
  assert.equal(keyboardVisible({...view(500),scale:1.2},780,focused),false);
  assert.equal(keyboardVisible({...view(780),keyboardHeight:350},780,focused),true);
});

test('keyboard remains open through intermediate frames, then releases at normal height',()=>{
  assert.equal(keyboardVisible(view(680),780,focused),false);
  assert.equal(keyboardVisible(view(680),780,{...focused,wasOpen:true}),true);
  assert.equal(keyboardVisible(view(750),780,{...focused,wasOpen:true}),false);
});

test('baseline is shared across visual width jitter but isolated across layout widths and orientations',()=>{
  const baselines = new Map();
  const portrait = {layoutWidth:320,layoutHeight:568,width:320,height:568};
  assert.equal(keyboardBaseline(baselines,portrait,'portrait'),568);
  const open = {...portrait,layoutHeight:205,width:319,height:205};
  const baseline = keyboardBaseline(baselines,open,'portrait');
  assert.equal(baseline,568);
  assert.equal(keyboardVisible({...open,scale:1},baseline,focused),true);
  assert.equal(keyboardBaseline(baselines,{...open,layoutWidth:568},'landscape'),205);
  assert.equal(keyboardVisible(view(482),568,focused),false);
  assert.equal(keyboardVisible(view(478),568,focused),true);
});

test('dock geometry uses the visible origin and the uppermost occlusion',()=>{
  const portrait = {width:375,height:392,offsetLeft:12,offsetTop:85};
  assert.deepEqual(visibleViewportBounds(portrait),{width:375,left:12,bottom:477});
  assert.equal(visibleViewportBounds({...portrait,keyboardTop:352}).bottom,352);
  assert.equal(visibleViewportBounds({...portrait,keyboardTop:550}).bottom,477);
});

test('IME conversion does not submit the current form',async()=>{
  const input = new EventTarget();
  const changes = [];
  const composition = trackComposition(input,event=>changes.push(event));
  input.dispatchEvent(new Event('compositionstart'));
  assert.equal(composition.blocksSubmit(),true);
  const enter = Object.assign(new Event('keydown'),{key:'Enter',keyCode:229});
  input.dispatchEvent(enter);
  input.dispatchEvent(new Event('compositionend'));
  assert.equal(composition.isComposing(),false);
  assert.equal(composition.blocksSubmit(),true);
  await new Promise(resolve=>setTimeout(resolve,5));
  assert.equal(composition.blocksSubmit(),false);
  assert.deepEqual(changes,[true,false]);
});

test('input test is available to a lone lobby host and closes on role or game changes',()=>{
  const lobby = {me:'host',host:'host',game:null,playing:false,players:[{id:'host'}]};
  assert.equal(canOpenInputTest(lobby),true);
  assert.equal(canOpenInputTest({...lobby,host:'guest'}),false);
  assert.equal(canOpenInputTest({...lobby,game:'tier'}),false);
  assert.equal(canOpenInputTest({...lobby,playing:true}),false);
  assert.equal(canOpenInputTest(null),false);
});
