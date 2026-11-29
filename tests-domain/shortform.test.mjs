import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {IDBFactory} from 'fake-indexeddb';
import ts from 'typescript-compiler';
import {createShortformDraft,normalizeShortformUrl,shortformIssue,shortformDuration,shortformSceneHighlights,shortformPublishingText} from '../src/shortform.ts';

const source=(kind='image',overrides={})=>({id:'asset-1',name:kind+'.png',kind,file:new File(['local media'],'photo.png',{type:'image/png'}),width:320,height:240,start:0,duration:4,...(kind==='video'?{mediaDuration:59.9}:{}),...overrides});
const draft=()=>({...createShortformDraft(),title:'피부 상담 안내',highlights:'제공받은 안내 문구\n진료 일정 확인',sources:[source()]});

test('accepts photo and clipped video together, while rejecting exact 60-second source videos and out-of-range trims',()=>{
  const value={...draft(),sources:[source(),source('video',{start:12,duration:8})]};
  assert.equal(shortformIssue(value),undefined);assert.equal(shortformDuration(value),12);
  assert.match(shortformIssue({...value,sources:[source('video',{mediaDuration:60})]}),/1분 미만/);
  assert.match(shortformIssue({...value,sources:[source('video',{start:59,duration:2})]}),/재생할 구간/);
  assert.match(shortformIssue({...value,sources:[source('video',{duration:NaN})]}),/장면 길이/);
  assert.match(shortformIssue({...value,sources:[source('image',{start:1})]}),/시작 시간/);
  assert.match(shortformIssue({...value,sources:[source('image',{duration:30}),source('image',{duration:30}),source('image',{duration:1})]}),/60초 이내/);
});
test('keeps complete approved copy when there are fewer scenes than key messages',()=>{
  const value={...draft(),layout:'sequence',highlights:'상담 후 일정 안내\n운영 시간은 홈페이지 확인\n가격과 조건은 상담 시 안내'};
  assert.equal(shortformSceneHighlights(value,0),value.highlights);
  const longer={...value,sources:Array.from({length:6},(_,index)=>source('image',{id:'asset-'+index}))};
  assert.deepEqual([...new Set(longer.sources.map((_,index)=>shortformSceneHighlights(longer,index)))],value.highlights.split('\n'));
  assert.equal(shortformSceneHighlights({...longer,layout:'poster'},5),value.highlights);
});
test('CTA URLs permit only complete HTTP(S) destinations without credentials or control characters',()=>{
  assert.equal(normalizeShortformUrl('https://shop.example/product?id=2'), 'https://shop.example/product?id=2');
  assert.equal(normalizeShortformUrl('http://example.com'), 'http://example.com/');
  for(const value of ['javascript:alert(1)','data:text/html,<h1>fake</h1>','file:///tmp/a','//example.com','https://a:password@example.com','https://exa\nmple.com','https://example.com\\@other.test'])assert.equal(normalizeShortformUrl(value),undefined,value);
  assert.match(shortformIssue({...draft(),cta:[{label:'상담 예약',url:'javascript:alert(1)'}]}),/홈페이지 주소/);
  assert.equal(shortformIssue({...draft(),cta:[{label:'상담 예약',url:'https://example.com/book'}]}),undefined);
  assert.match(shortformPublishingText({...draft(),cta:[{label:'상담 예약',url:'https://example.com/book'}]}),/MP4 안의 버튼 그림에는 클릭 기능이 없습니다/);
});

globalThis.indexedDB=new IDBFactory();globalThis.window=new EventTarget();globalThis.shortformOwner='owner-a';
let storageSource=await readFile(new URL('../src/shortform-storage.ts',import.meta.url),'utf8');
storageSource=storageSource.replace("import {storageNamespace} from './beta-session';","const storageNamespace=()=>globalThis.shortformOwner;");
const storageCode=ts.transpileModule(storageSource,{compilerOptions:{module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2022}}).outputText;
const {saveShortformDraft,loadShortformDraft}=await import('data:text/javascript;base64,'+Buffer.from(storageCode).toString('base64'));
test('local draft keeps original media and exact copy in its account namespace after a session changes',async()=>{
  const first={...draft(),title:'확정한 제목',cta:[{label:'예약',url:'https://example.com/book'}]};
  const pending=saveShortformDraft(first,'owner-a');globalThis.shortformOwner='owner-b';await pending;
  assert.equal(await loadShortformDraft(),undefined);
  const restored=await loadShortformDraft('owner-a');assert.equal(restored.title,first.title);assert.deepEqual(restored.cta,first.cta);
  assert.equal(await restored.sources[0].file.text(),'local media');
  await Promise.all([saveShortformDraft({...first,title:'이전 문구'},'owner-a'),saveShortformDraft({...first,title:'마지막 수정'},'owner-a')]);
  assert.equal((await loadShortformDraft('owner-a')).title,'마지막 수정');
});
