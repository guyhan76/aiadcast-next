import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {IDBFactory,IDBDatabase} from 'fake-indexeddb';
import ts from 'typescript-compiler';
import {createMixedCarouselDraft,createMixedCard,addMixedSources,replaceMixedSource,mixedCarouselFromImages,mixedCardDraft,mixedCardIssue,mixedCarouselIssue,mixedCarouselOutputFormat,applyMixedCarouselPlan,validMixedCarouselDraft} from '../src/mixed-carousel.ts';
import {carouselRecipeIds} from '../src/story-carousel.ts';

const source=(kind='image',overrides={})=>({id:crypto.randomUUID(),name:kind+'.'+(kind==='image'?'png':'mp4'),kind,file:new File(['original-'+kind],kind+'.'+(kind==='image'?'png':'mp4'),{type:kind==='image'?'image/png':'video/mp4'}),width:720,height:900,start:0,duration:kind==='image'?4:2,...(kind==='video'?{mediaDuration:4}:{}),...overrides});
const filled=()=>{const draft=addMixedSources(createMixedCarouselDraft(),[source(),source('video')]);return {...draft,cards:draft.cards.map((card,i)=>({...card,title:'확정 제목 '+(i+1),body:'제공된 사실'}))};};
const plan=(count=3)=>({version:2,style:'expert',continuity:'제공 사실을 순서대로 설명합니다.',cards:Array.from({length:count},(_,index)=>({scene:'원본을 보존한 장면 '+index,caption:'제목 '+index,body:'확정 정보 '+index,purpose:index===0?'hook':index===count-1?'closing':'explain',layout:index%2?'editorial':'immersive',motion:'원본 영상의 움직임 유지'}))});

test('mixed cards preserve file bytes and accept odd counts without changing source order',async()=>{
  const first=source(),second=source('video'),third=source();
  const draft=addMixedSources(createMixedCarouselDraft(),[first,second,third]);
  assert.equal(draft.cards.length,3);assert.deepEqual(draft.cards.map(card=>card.source),[first,second,third]);
  assert.equal(await draft.cards[1].source.file.text(),'original-video');assert.equal(validMixedCarouselDraft(draft),true);
  const full={...draft,cards:Array.from({length:10},()=>createMixedCard(source()))};
  assert.throws(()=>addMixedSources(full,[source()]),/MIXED_TOO_MANY_CARDS/);assert.equal(full.cards.length,10);
});
test('aggregate size and a missing AI-return card are rejected before replacing originals',()=>{
  const draft=filled(),before=draft.cards[1].source;
  assert.throws(()=>replaceMixedSource(draft,'missing',source('video')),/MIXED_CARD_MISSING/);
  const big=source('video',{file:new File([new Uint8Array(20*1024*1024)],'clip.mp4',{type:'video/mp4'})});
  const near={...draft,cards:[createMixedCard(big),createMixedCard(big),createMixedCard()]};
  assert.throws(()=>addMixedSources(near,[source()]),/MIXED_TOTAL_BYTES/);
  assert.equal(draft.cards[1].source,before);
});
test('generated image import defaults to source-only and keeps baked text out of overlays',()=>{
  const images=[source(),source()];
  const draft=mixedCarouselFromImages({id:'batch',files:images.map(s=>s.file),title:'승인된 광고',captions:['첫 문구','두 번째 문구']},images,'ko');
  assert.ok(draft.cards.every(card=>card.showText===false));assert.equal(mixedCardDraft(draft,0).showText,false);
  assert.equal(mixedCardIssue(draft,0),undefined);assert.equal(draft.cards[0].source,images[0]);
  assert.equal(draft.cards[0].title,'첫 문구');
});
test('v2 planning only changes copy and direction, preserving IDs, bytes and hidden overlays',()=>{
  const draft=addMixedSources(createMixedCarouselDraft(),[source(),source('video'),source()]);draft.cards[0].showText=false;
  const applied=applyMixedCarouselPlan(draft,plan());
  assert.equal(applied.resolvedStyle,'expert');assert.equal(applied.cards[0].showText,false);
  assert.deepEqual(applied.cards.map(card=>card.id),draft.cards.map(card=>card.id));
  assert.deepEqual(applied.cards.map(card=>card.source),draft.cards.map(card=>card.source));
  assert.equal(applied.cards[1].body,'확정 정보 1');assert.equal(applied.cards[1].sceneNote,'원본을 보존한 장면 1');
  assert.equal(applied.cards[1].motionNote,'원본 영상의 움직임 유지');
  assert.throws(()=>applyMixedCarouselPlan(draft,plan(2)),/INVALID_STORY_PLAN/);
});
test('v3 mixed planning retains resolved style and existing media without implying generated evidence composition',()=>{
  const draft=addMixedSources(createMixedCarouselDraft(),[source(),source('video'),source()]);draft.cards[0].showText=false;
  const approved={...plan(),version:3,compositionPolicy:'varied',referenceRoles:[{referenceId:'a'.repeat(64),role:'before-after',summary:'첨부한 원본 전후 사진'}],cards:plan().cards.map((card,i)=>({...card,primarySkill:carouselRecipeIds[i],accentSkills:[],composition:['hero','comparison','closing'][i],modelPolicy:'none',referenceIds:['a'.repeat(64)],protectedRegions:i===1?[{referenceId:'a'.repeat(64),kind:'before-after',crop:{x:0,y:500,width:1000,height:500}}]:[]}))};
  const applied=applyMixedCarouselPlan(draft,approved);
  assert.equal(applied.resolvedStyle,'expert');assert.equal(applied.cards[0].showText,false);
  assert.deepEqual(applied.cards.map(card=>card.id),draft.cards.map(card=>card.id));
  assert.deepEqual(applied.cards.map(card=>card.source),draft.cards.map(card=>card.source));
  assert.equal(applied.cards[1].body,approved.cards[1].body);
  assert.equal(applied.cards[1].protectedRegions,undefined);assert.equal(applied.cards[1].primarySkill,undefined);
  assert.equal(validMixedCarouselDraft(applied),true);
});
test('only the final card receives an explicit CTA and video trims remain bounded',()=>{
  const draft={...filled(),finalCta:'자세히 보기',ctaUrl:'https://example.com/product'};
  assert.deepEqual(mixedCardDraft(draft,0).cta,[]);assert.deepEqual(mixedCardDraft(draft,1).cta,[{label:'자세히 보기',url:'https://example.com/product'}]);
  assert.equal(mixedCardDraft(draft,0).format,'4:5');assert.equal(mixedCardDraft(draft,0).motion,'still');
  assert.match(mixedCarouselIssue({...draft,ctaUrl:'javascript:alert(1)'}),/연결 주소/);
  assert.match(mixedCardIssue({...draft,cards:[draft.cards[0],{...draft.cards[1],source:source('video',{mediaDuration:60})}]},1),/1분 미만/);
  assert.match(mixedCardIssue({...draft,cards:[draft.cards[0],{...draft.cards[1],source:source('video',{start:3,duration:2})}]},1),/재생할 구간/);
});

test('recommended carousel format follows actual video presence and publishing purpose',()=>{
  const images=addMixedSources(createMixedCarouselDraft(),[source(),source()]);
  assert.equal(mixedCarouselOutputFormat(images),'4:5');
  assert.equal(mixedCarouselOutputFormat({...images,postingMode:'ads'}),'4:5');
  assert.equal(mixedCardDraft({...images,postingMode:'ads'},0).format,'4:5');
  const video={...filled(),postingMode:'ads'};
  assert.equal(mixedCarouselOutputFormat(video),'1:1');
  assert.equal(mixedCardDraft(video,0).format,'1:1');
  assert.equal(mixedCardDraft(video,1).format,'1:1');
  assert.equal(mixedCarouselOutputFormat({...video,postingMode:'post'}),'4:5');
  const noVideo=replaceMixedSource(video,video.cards[1].id,source());
  assert.equal(mixedCarouselOutputFormat(noVideo),'4:5');
  assert.equal(mixedCarouselOutputFormat({...video,postingMode:undefined}),'4:5');
  assert.equal(validMixedCarouselDraft({...video,postingMode:'untrusted'}),false);
  assert.match(mixedCarouselIssue({...video,postingMode:'untrusted'}),/게시 목적/);
  assert.equal(validMixedCarouselDraft({...video,postingMode:undefined}),true);
});

globalThis.indexedDB=new IDBFactory();globalThis.window=new EventTarget();globalThis.mixedOwner='account-a';
let storageSource=await readFile(new URL('../src/mixed-carousel-storage.ts',import.meta.url),'utf8');
storageSource=storageSource.replace("import {storageNamespace} from './beta-session';",'const storageNamespace=()=>globalThis.mixedOwner;');
storageSource=storageSource.replace("from './mixed-carousel'",'from '+JSON.stringify(new URL('../src/mixed-carousel.ts',import.meta.url).href));
const code=ts.transpileModule(storageSource,{compilerOptions:{module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2022}}).outputText;
const storage=await import('data:text/javascript;base64,'+Buffer.from(code).toString('base64'));
test('account storage preserves originals, keeps the latest write, and exposes the prior draft',async()=>{
  const first=filled();const saving=storage.saveMixedCarouselDraft(first,'account-a');globalThis.mixedOwner='account-b';await saving;
  assert.equal(await storage.loadMixedCarouselDraft(),undefined);
  const restored=await storage.loadMixedCarouselDraft('account-a');assert.equal(await restored.cards[0].source.file.text(),'original-image');
  await Promise.all([storage.saveMixedCarouselDraft({...first,brief:'먼저 쓴 내용'},'account-a'),storage.saveMixedCarouselDraft({...first,brief:'마지막 수정'},'account-a')]);
  assert.equal((await storage.loadMixedCarouselDraft('account-a')).brief,'마지막 수정');
  const next=createMixedCarouselDraft();await storage.saveMixedCarouselDraft(next,'account-a');
  assert.equal((await storage.loadPreviousMixedCarouselDraft('account-a')).brief,'마지막 수정');
  assert.equal((await storage.loadMixedCarouselDraft('account-a')).id,next.id);
  assert.equal(await storage.loadPreviousMixedCarouselDraft('account-b'),undefined);
});
test('a failed IndexedDB write remains recoverable in memory and can be retried',async()=>{
  const draft={...filled(),brief:'보관 실패 후에도 유지할 내용'},original=IDBDatabase.prototype.transaction;
  IDBDatabase.prototype.transaction=function(names,mode,...rest){if(mode==='readwrite')throw Error('quota');return original.call(this,names,mode,...rest);};
  try{await assert.rejects(storage.saveMixedCarouselDraft(draft,'quota-account'),/quota/);assert.equal((await storage.loadMixedCarouselDraft('quota-account')).brief,draft.brief);}
  finally{IDBDatabase.prototype.transaction=original;}
  await storage.saveMixedCarouselDraft(draft,'quota-account');
  assert.equal(await (await storage.loadMixedCarouselDraft('quota-account')).cards[1].source.file.text(),'original-video');
});
