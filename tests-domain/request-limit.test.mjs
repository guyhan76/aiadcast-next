import test from 'node:test';
import assert from 'node:assert/strict';
import {requestLimit} from '../server/request-limit.mjs';
const from=(address,extra={})=>({headers:{...(address?{'cf-connecting-ip':address}:{}),...extra}});
const times=(count,run)=>Array.from({length:count},run);

test('one visitor who signs in too often does not block another',()=>{
 let time=0;const allow=requestLimit({now:()=>time});
 assert.ok(times(20,()=>allow(from('203.0.113.1'),true)).every(Boolean));
 assert.equal(allow(from('203.0.113.1'),true),false);
 assert.equal(allow(from('203.0.113.1'),false),true);
 assert.equal(allow(from('2001:db8::2'),true),true);
 time=60_000;assert.equal(allow(from('203.0.113.1'),true),true);
});
test('a missing or invalid address and a forged x-forwarded-for share one limit',()=>{
 const allow=requestLimit({now:()=>0});
 times(20,(_,i)=>allow(from(i%2?undefined:'made-up-'+i,{'x-forwarded-for':'198.51.100.'+i}),true));
 assert.equal(allow(from(undefined,{'x-forwarded-for':'198.51.100.99'}),true),false);
});
test('everyone together stays under a ceiling, which blocked requests do not use up',()=>{
 const allow=requestLimit({now:()=>0});
 times(1000,()=>allow(from('203.0.113.1'),true));
 const passed=times(300,(_,i)=>allow(from('198.51.100.'+(i%250)),true)).filter(Boolean).length;
 assert.equal(passed,280);
});
