import {test} from 'node:test';import assert from 'node:assert/strict';
import React from 'react';import {act,create} from 'react-test-renderer';
import {readFile} from 'node:fs/promises';import {createRequire} from 'node:module';import {pathToFileURL} from 'node:url';import ts from 'typescript-compiler';
const require=createRequire(import.meta.url);
let source=await readFile(new URL('../src/ResultReport.tsx',import.meta.url),'utf8');
source=source.replace("import {useUiLanguage} from './ui-language';",'const useUiLanguage=()=>({t:ko=>ko});')
 .replace("import './result-report.css';",'').replace("import {apiRequest} from './generation-client';",'const apiRequest=(...args)=>globalThis.__reportRequest(...args);');
const code=ts.transpileModule(source,{compilerOptions:{jsx:ts.JsxEmit.ReactJSX,module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2022}}).outputText.replace(/from ["'](react(?:\/jsx-runtime)?)["']/g,(_,name)=>`from ${JSON.stringify(pathToFileURL(require.resolve(name)).href)}`);
const {ResultReport}=await import('data:text/javascript;base64,'+Buffer.from(code).toString('base64'));globalThis.IS_REACT_ACT_ENVIRONMENT=true;
const button=r=>r.root.findAllByType('button').find(b=>b.props.onClick);
test('inappropriate-content report is the default reason and reaches the review queue without details',async()=>{
 const calls=[];globalThis.__reportRequest=async(...args)=>{calls.push(args);return {};};
 let r,reported=0;
 try{
  await act(()=>{r=create(React.createElement(ResultReport,{jobId:'job-12345678',onReported:()=>reported++}));});
  assert.equal(r.root.findByType('summary').children.join(''),'결과 신고');
  await act(()=>button(r).props.onClick());
  assert.equal(calls.length,1);
  assert.equal(calls[0][0],'/api/generations/job-12345678/report');
  assert.match(calls[0][1].description,/^\[부적절한 콘텐츠/);
  assert.ok(calls[0][1].description.length>=10);
  assert.equal(reported,1);
  assert.equal(button(r).props.disabled,true);
  await act(()=>button(r).props.onClick());assert.equal(calls.length,1);
 }finally{if(r)await act(()=>r.unmount());}
});
test('a chosen reason and details are sent; a failed send stays retryable',async()=>{
 let fail=true;const calls=[];globalThis.__reportRequest=async(...args)=>{calls.push(args);if(fail)throw Error('offline');return {};};
 let r;
 try{
  await act(()=>{r=create(React.createElement(ResultReport,{jobId:'job-abcdefgh'}));});
  await act(()=>r.root.findAllByType('input').find(i=>i.props.value==='defect').props.onChange());
  await act(()=>r.root.findByType('textarea').props.onChange({target:{value:'  가격이 다르게 표시됨 '}}));
  await act(()=>button(r).props.onClick());
  assert.equal(button(r).props.disabled,false);
  assert.match(r.root.findByProps({role:'status'}).children.join(''),/보내지 못했습니다/);
  fail=false;await act(()=>button(r).props.onClick());
  assert.equal(calls.at(-1)[1].description,'[상품·문구·규격이 입력과 다름] 가격이 다르게 표시됨');
  assert.equal(button(r).props.disabled,true);
 }finally{if(r)await act(()=>r.unmount());}
});
test('an already reported result is shown as received and cannot be sent again',async()=>{
 globalThis.__reportRequest=async()=>assert.fail('network');
 let r;try{await act(()=>{r=create(React.createElement(ResultReport,{jobId:'job-zzzzzzzz',reported:true}));});assert.equal(button(r).props.disabled,true);}finally{if(r)await act(()=>r.unmount());}
});
