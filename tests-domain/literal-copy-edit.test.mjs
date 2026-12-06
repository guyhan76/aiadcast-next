import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import sharp from 'sharp';
import {ContactLineImageAdapter} from '../server/contact-line-edit.mjs';
import {GenerationService} from '../server/generation-service.mjs';
import {hashBytes} from '../server/openai-image-adapter.mjs';
import {literalCopyRequest,literalReviewResponse} from '../server/literal-copy-edit.mjs';

const before='몰입감을 국대화한',after='몰입감을 극대화한';
const instruction='"'+before+'"-> "'+after+'"으로 수정해주세요. 나머지는 모두 그대로 유지해주세요.';
const change={before,after,oldInk:'국',newInk:'극'};
test('an explicit spelling change is isolated from compound edits, preservation and dimension requests',()=>{
  assert.deepEqual(literalCopyRequest(instruction),change);
  assert.deepEqual(literalCopyRequest(before+' → '+after),change);
  assert.deepEqual(literalCopyRequest(before+' -> '+after+'으로 수정해주세요.'),change);
  assert.deepEqual(literalCopyRequest('“'+before+'”을 “'+after+'”으로 교정해 주세요.'),change);
  assert.equal(literalCopyRequest('"국" → "극". 가격도 바꿔주세요.'),null);
  assert.equal(literalCopyRequest('"국" → "극"으로 수정하지 마세요.'),null);
  assert.equal(literalCopyRequest('"국" → "국"'),null);
  assert.equal(literalCopyRequest('가로 400mm, 세로 300mm로 수정'),null);
  assert.equal(literalCopyRequest('"400mm" → "500mm"'),null);
});
test('a successful verdict requires one source and the actual corrected line including unchanged surrounding words',()=>{
  const check=(copy,initial=true)=>{
    const value={choices:[{message:{content:JSON.stringify({copy,requestedChangesApplied:initial})}}]};
    return JSON.parse(literalReviewResponse(value,change).choices[0].message.content);
  };
  const line={source:'헤드라인 '+before,observed:'헤드라인 '+after,replacement:null};
  assert.equal(check([line]).copy[0].replacement,'헤드라인 '+after);
  assert.equal(check([line],false).requestedChangesApplied,false);
  assert.equal(check([]).requestedChangesApplied,false);
  assert.equal(check([line,line]).requestedChangesApplied,false);
  const old=check([{...line,observed:line.source}]).copy[0];
  assert.notEqual(old.observed,old.replacement);
  assert.equal(check([line,{source:'685,500원',observed:'600원',replacement:'600원'}]).copy[1].replacement,null);
});

const usage={prompt_tokens:80,completion_tokens:40};
const response=data=>Response.json({choices:[{finish_reason:'stop',message:{content:JSON.stringify(data)}}],usage});
test('mobile instruction can retry a held spelling, accept the corrected image and retrieve the intact original',async t=>{
  const width=640,height=800,top=46;
  const word=text=>sharp({text:{text:'<span foreground="white">'+text+'</span>',font:'Noto Sans CJK KR Bold 50',rgba:true}}).png().toBuffer({resolveWithObject:true});
  const [prefix,glyph,suffix,correct]=await Promise.all(['몰입감을','국','대화한','극'].map(word));
  const left=22+prefix.info.width+14;
  const otherCopy=await sharp({text:{text:'<span foreground="white">685,500원  1189×266×367mm</span>',font:'sans 18',rgba:true}}).png().toBuffer();
  const bytes=await sharp({create:{width,height,channels:4,background:'#161616'}}).composite([
    {input:prefix.data,left:22,top},{input:glyph.data,left,top},{input:suffix.data,left:left+glyph.info.width+7,top},{input:otherCopy,left:25,top:535}
  ]).png().toBuffer();
  const original={bytes,width,height,mime:'image/png',sha256:hashBytes(bytes),model:'fixture',role:'creative',composition:'complete-ad',cost:{microUsd:0},usage:{}};
  const asset={width,height,sha256:original.sha256,data:'data:image/png;base64,'+bytes.toString('base64')};
  const rect=[Math.floor((left-3)*1000/width),Math.floor((top-3)*1000/height),
    Math.ceil((left+glyph.info.width+3)*1000/width),Math.ceil((top+glyph.info.height+3)*1000/height)];
  let observed=before,unique=true,maskedCalls=0,locators=0;
  const adapter=new ContactLineImageAdapter({enableEdits:true,apiKey:'fixture',fetchImpl:async(url,init)=>{
    if(url.endsWith('/images/edits')){
      maskedCalls++;
      assert.ok(init.body.get('mask') instanceof Blob);
      const result=await sharp({create:{width:1024,height:1024,channels:4,background:'#65ac81'}}).png().toBuffer();
      return Response.json({data:[{b64_json:result.toString('base64')}],usage:{input_tokens:2,input_tokens_details:{text_tokens:1,image_tokens:1},output_tokens:1}});
    }
    const data=JSON.parse(init.body);
    if(data.response_format.json_schema.name==='locate_literal_copy'){
      locators++;return response({unique,sourceText:before,selectedText:'국',box:rect});
    }
    assert.equal(data.response_format.json_schema.name,'review_full_scene');
    assert.ok(data.messages[1].content.filter(x=>x.type==='image_url').length>=4);
    return response({requestedChangesApplied:true,sceneContinuous:true,unrelatedContentPreserved:true,
      copy:[{source:before,replacement:null,observed},{source:'685,500원',replacement:null,observed:'685,500원'}],
      protectedObjects:[],camera:{requested:'keep',observed:'other',matches:true},
      product:{visibleWornShoes:0,shoeFaces:[],outlineAndPanels:'match',colorsAndMaterials:'match',logoSideAndOrientation:'match',markingsAndPlacement:'match'}});
  }});
  adapter.generate=async()=>original;
  const service=new GenerationService({enabled:true,providerConfigured:true,budgetMicros:3000000,adapter});
  t.after(()=>service.close());
  const project=await service.create({requestId:randomUUID(),projectId:randomUUID(),source:asset,request:{
    version:1,mode:'creative',operation:'image-product-concept',subjectType:'physical-product',productName:'모니터',productProfile:{category:'other'},
    brief:'headline fixture',source:{sha256:original.sha256},references:[],copy:{},specifications:[],output:{format:'9:16',locale:'ko',compositionKey:'{}'}}});
  await service.waitForIdle();service.accept(project.job.id,original.sha256);service.selectiveEditingEnabled=true;
  const make=()=>service.createSelectiveEdit({requestId:randomUUID(),projectId:randomUUID(),sourceJobId:project.job.id,
    sourceHash:original.sha256,mask:{mode:'scene'},prompt:instruction,creditQuote:service.creditQuote()});
  const wallet=service.wallet();
  const first=await make();await service.waitForIdle();
  const hold=service.job(first.job.id);assert.equal(hold.errorCode,'EDIT_POSE_QUALITY_FAILED');
  assert.equal(hold.artifact,null);assert.deepEqual(service.wallet(),wallet);
  unique=false;
  const ambiguous=await make();await service.waitForIdle();
  assert.equal(service.job(ambiguous.job.id).errorCode,'EDIT_TARGET_UNCLEAR');
  unique=true;observed=after;
  const retry=await make();await service.waitForIdle();
  const ready=service.job(retry.job.id);assert.equal(ready.state,'ready',ready.errorCode);
  service.accept(ready.id,ready.artifactId);
  const final=service.job(ready.id),saved=Buffer.from(final.artifact.dataUrl.split(',')[1],'base64');
  assert.equal(hashBytes(saved),ready.artifactId);
  assert.equal(service.job(project.job.id).artifactId,original.sha256);
  const a=await sharp(bytes).ensureAlpha().raw().toBuffer(),b=await sharp(saved).ensureAlpha().raw().toBuffer();
  let changed=0;
  for(let y=0;y<height;y++)for(let x=0;x<width;x++){
    const i=(y*width+x)*4;
    if(a.readUInt32BE(i)===b.readUInt32BE(i))continue;
    assert.ok(x>=Math.floor(rect[0]*width/1000)&&x<Math.ceil(rect[2]*width/1000)&&y>=Math.floor(rect[1]*height/1000)&&y<Math.ceil(rect[3]*height/1000));
    changed++;
  }
  assert.ok(changed>0);assert.equal(locators,3);assert.ok(maskedCalls<=2);
  if(!maskedCalls){
    const region={left,top,width:glyph.info.width,height:glyph.info.height};
    const expectedGlyph=await sharp(correct.data).resize(region.width,region.height,{fit:'fill'}).png().toBuffer();
    const expected=await sharp({create:{width:region.width,height:region.height,channels:4,background:'#161616'}})
      .composite([{input:expectedGlyph}]).raw().toBuffer();
    const diff=async image=>{
      const actual=await sharp(image).extract(region).ensureAlpha().raw().toBuffer();
      return actual.reduce((sum,value,index)=>sum+Math.abs(value-expected[index]),0);
    };
    assert.ok(await diff(saved)<await diff(bytes),'the replacement must be closer to 극 than the original 국');
  }
});
