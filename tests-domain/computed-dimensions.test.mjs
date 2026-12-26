import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import sharp from 'sharp';
import {starterProject,prepareCampaign} from '../src/consumer-campaign.ts';
import {buildGenerationRequest} from '../src/generation.ts';
import {GenerationService,normalizeGenerationRequest} from '../server/generation-service.mjs';
import {OpenAIImageAdapter,ProviderFailure} from '../server/openai-image-adapter.mjs';
import {placeArrows,arrowSvg,dimensionHoldMicros} from '../server/computed-dimensions.mjs';
import {normalizeLandmarkProposal} from '../server/dimension-landmark-assistant.mjs';
import {amountsIn,inventedPrices,priceLockPrompt,suppliedPriceFacts,PRICE_CHECK_HOLD_MICROS} from '../server/ad-price-check.mjs';
import {providerFailureMessage} from '../src/provider-failure-message.ts';

const sha=b=>createHash('sha256').update(b).digest('hex');
const W=864,H=1536;
const picture=(w,h,color)=>sharp({create:{width:w,height:h,channels:3,background:color}}).png().toBuffer();
const photo=await picture(1000,1000,'#ffffff'),advert=await picture(W,H,'#eadfce');
// Edges of a photographed parcel box, 0..1000 over the picture.
const box={located:true,clean:true,outline1000:[[250,400],[520,330],[760,400],[756,540],[520,620],[252,540]],
 edges1000:[{axis:'width',start:[252,540],end:[520,620]},{axis:'depth',start:[520,620],end:[756,540]},{axis:'height',start:[760,400],end:[756,540]}],protected1000:[[60,30,940,220],[60,800,940,960]],inset1000:null};
function request(mode='main',brief=''){
 const p=starterProject('other');
 return normalizeGenerationRequest(buildGenerationRequest(prepareCampaign({...p,product:{name:'box.png',data:'data:image/png;base64,'+photo.toString('base64'),width:1000,height:1000,sha256:sha(photo)},productName:'택배 상자',generation:{...p.generation,brief},
  productProfile:{...p.productProfile,specType:'rectangular'},dimensions:{...p.dimensions,width:'340',depth:'250',height:'210',displayUnit:'mm'},dimensionAnnotation:{method:'ai',mode,snapshot:''}})));
}
const reply=(content,usage={prompt_tokens:1000,completion_tokens:100})=>Response.json({choices:[{finish_reason:'stop',message:{role:'assistant',content:JSON.stringify(content)}}],usage});
function adapterWith({landmarks=box,audit=[['A','width'],['B','depth'],['C','height']],items=[],calls=[],fail={}}={}){
 return new OpenAIImageAdapter({apiKey:'fixture',fetchImpl:async(url,options)=>{
  if(String(url).includes('/images/')){calls.push('image');return Response.json({data:[{b64_json:advert.toString('base64')}],usage:{input_tokens:20,input_tokens_details:{text_tokens:10,image_tokens:10},output_tokens:100}});}
  const name=JSON.parse(options.body).response_format.json_schema.name;calls.push(name);
  if(fail[name])return fail[name]();
  if(name==='printed_prices')return reply({items});
  if(name==='dimension_landmarks_v2')return reply(landmarks);
  return reply({certain:true,assignments:audit.map(([span,axis])=>({span,axis}))});
 }});
}
const run=(adapter,r)=>adapter.generate({request:r,source:{bytes:photo,mime:'image/png',sha256:sha(photo),width:1000,height:1000},references:[],attemptId:'attempt-0001'});
const IMAGE=10*5+10*8+100*30,TEXT=1000*2+100*10;

test('arrows run parallel to the lower product edges, outside the product and all copy',()=>{
 const landmarks=normalizeLandmarkProposal(box,{specType:'rectangular'}),plan=placeArrows(landmarks,request(),W,H);assert.ok(plan);
 assert.deepEqual(plan.planned.map(p=>p.axis),['width','depth','height']);
 for(const [i,p] of plan.planned.entries()){
  const e=landmarks.edges[i],edge=[(e.end[0]-e.start[0])*W,(e.end[1]-e.start[1])*H],arrow=[p.b[0]-p.a[0],p.b[1]-p.a[1]];
  assert.ok(Math.abs(Math.hypot(...edge)-Math.hypot(...arrow))<.01,'full measured length');
  assert.ok(Math.abs(edge[0]*arrow[1]-edge[1]*arrow[0])<.01,'parallel');
 }
 const [width,depth,height]=plan.planned;
 assert.ok(width.a[1]>.54*H&&depth.b[1]>.54*H,'width and depth sit below the product');assert.ok(height.a[0]>.76*W,'height stands beside it');
 const svg=arrowSvg(plan);for(const value of ['340','250','210'])assert.ok(svg.includes('>'+value+'<'));
});
test('one paid image keeps the review contract and receives calculated arrows',async()=>{
 const calls=[],result=await run(adapterWith({calls}),request());
 assert.equal(calls.filter(c=>c==='image').length,1);assert.deepEqual([...calls].sort(),['dimension_axis_audit','dimension_landmarks_v2','image','printed_prices']);
 assert.deepEqual(result.dimensionOverlay,{version:1,layout:'main',mode:'arrows'});
 assert.notEqual(result.sha256,sha(advert));assert.equal(result.sha256,sha(result.bytes));assert.deepEqual([result.width,result.height],[W,H]);
 assert.equal(result.cost.microUsd,IMAGE+TEXT*3);assert.equal(result.cost.dimensionAnalysisMicros,TEXT*2);assert.equal(result.cost.priceCheckMicros,TEXT);
});
test('inset draws a measured photo card and leaves the rest of the advertisement unchanged',async()=>{
 const result=await run(adapterWith(),request('inset'));assert.equal(result.dimensionOverlay.mode,'arrows');
 const [a,b]=await Promise.all([advert,result.bytes].map(v=>sharp(v).removeAlpha().raw().toBuffer()));
 for(let y=0;y<H*.29;y+=7)for(let x=0;x<W;x+=11){const i=(y*W+x)*3;assert.equal(a[i],b[i]);}
 assert.notDeepEqual(a,b);
});
test('an uncertain edge, a swapped axis or a failed analysis shows numbers, never a guessed arrow',async()=>{
 const cases=[{landmarks:{...box,located:false,outline1000:[],edges1000:[]}},{audit:[['A','depth'],['B','width'],['C','height']]},{fail:{dimension_landmarks_v2:()=>new Response('{}',{status:500})}}];
 for(const options of cases){
  const result=await run(adapterWith(options),request());assert.equal(result.dimensionOverlay.mode,'numbers');assert.ok(result.dimensionOverlay.reason);
  if(options.fail)assert.equal(result.cost.dimensionAnalysisMicros,180000);
 }
});
test('a very short text line no longer discards otherwise valid product edges',()=>{
 assert.ok(normalizeLandmarkProposal({...box,protected1000:[[54,240,153,246]]},{specType:'rectangular'}));
 assert.equal(normalizeLandmarkProposal({...box,protected1000:[[153,240,54,246]]},{specType:'rectangular'}),null);
});

test('price facts read ordinary Korean amounts without treating sizes as prices',()=>{
 assert.ok(amountsIn('1만 9,900원').has(19900));assert.ok(amountsIn('460.7만원').has(4607000));assert.ok(amountsIn('3천원').has(3000));assert.ok(amountsIn('5백만원').has(5000000));
 assert.equal(suppliedPriceFacts(request()).price,false);assert.match(priceLockPrompt(request()),/NO PRICE WAS SUPPLIED/);
 const priced=request('main','정가 20,000원, 할인가 1만 5천원');assert.equal(suppliedPriceFacts(priced).price,true);assert.doesNotMatch(priceLockPrompt(priced),/NO PRICE WAS SUPPLIED/);
 const item=(kind,text)=>({kind,text});
 assert.deepEqual(inventedPrices([item('price','15,000원'),item('price','₩20,000'),item('rate','25% OFF')],priced),[]);
 assert.deepEqual(inventedPrices([item('price','10매 19,900원'),item('rate','30%')],priced).map(i=>i.text),['10매 19,900원','30%']);
 assert.deepEqual(inventedPrices([item('price','1,000매 500원')],request('main','1,000매 500원')),[]);
 assert.equal(inventedPrices([item('price','19,900원')],request('main','배터리 19900 mAh')).length,1);
});
test('an invented price is held back with its known cost; a supplied price is delivered',async()=>{
 const items=[{kind:'price',text:'19,900원'}];
 await assert.rejects(run(adapterWith({items}),request()),e=>e instanceof ProviderFailure&&e.code==='AD_PRICE_NOT_SUPPLIED'&&!e.uncertain&&e.knownCostMicros===IMAGE+TEXT*3);
 assert.ok((await run(adapterWith({items}),request('main','10매 19,900원'))).bytes);
 assert.match(providerFailureMessage('AD_PRICE_NOT_SUPPLIED','ko'),/차감되지 않았습니다/);
});
test('an unavailable price check never discards the paid advertisement',async()=>{
 const lost=await run(adapterWith({fail:{printed_prices:()=>{throw Error('network');}}}),request());assert.equal(lost.cost.priceCheckMicros,PRICE_CHECK_HOLD_MICROS);
 const refused=await run(adapterWith({fail:{printed_prices:()=>new Response('{}',{status:429})}}),request());assert.equal(refused.cost.priceCheckMicros,0);
});
test('service releases the customer credit when an invented price is held back',async t=>{
 const service=new GenerationService({enabled:true,providerConfigured:true,testCredits:3,budgetMicros:2_000_000,adapter:adapterWith({items:[{kind:'price',text:'19,900원'}]})});t.after(()=>service.close());
 const before=service.wallet().available,{generationInputs}=await import('../src/generation-input.ts');
 const p=starterProject('other'),project=prepareCampaign({...p,product:{name:'box.png',data:'data:image/png;base64,'+photo.toString('base64'),width:1000,height:1000,sha256:sha(photo)},productName:'택배 상자',productProfile:{...p.productProfile,specType:'rectangular'},dimensions:{...p.dimensions,width:'340',depth:'250',height:'210'},dimensionAnnotation:{method:'ai',mode:'main',snapshot:''}});
 const {job}=await service.create({requestId:crypto.randomUUID(),projectId:project.id,request:buildGenerationRequest(project),...generationInputs(project)});
 await Promise.all([...service.tasks]);
 const done=service.job(job.id);assert.equal(done.state,'failed');assert.equal(done.errorCode,'AD_PRICE_NOT_SUPPLIED');assert.equal(service.wallet().available,before);assert.equal(service.wallet().reserved,0);
});
test('labels stay readable without competing with the product, on one line with their unit, and next to their own arrow',()=>{
 const plan=placeArrows(normalizeLandmarkProposal(box,{specType:'rectangular'}),request(),W,H);
 assert.ok(plan.font>=W*.03&&plan.font<=W*.036);
 for(const p of plan.planned){assert.ok(p.texts.length<=2);assert.match(p.texts.at(-1),/\d mm$/);
  const [x,y,w,h]=p.label,c=[x+w/2,y+h/2],mid=q=>Math.hypot(c[0]-(q.a[0]+q.b[0])/2,c[1]-(q.a[1]+q.b[1])/2);
  for(const other of plan.planned)if(other!==p)assert.ok(mid(p)<mid(other));}
});
test('a product close to both page edges keeps its height label inside the page',()=>{
 const wide={...box,outline1000:[[90,400],[500,330],[905,400],[902,540],[500,620],[92,540]],edges1000:[{axis:'width',start:[92,540],end:[500,620]},{axis:'depth',start:[500,620],end:[902,540]},{axis:'height',start:[905,400],end:[902,540]}]};
 const plan=placeArrows(normalizeLandmarkProposal(wide,{specType:'rectangular'}),request(),W,H);assert.ok(plan);
 for(const {label:[x,y,w,h]} of plan.planned)assert.ok(x>=0&&y>=0&&x+w<=W&&y+h<=H);
});
test('a large product just above an icon row keeps every label readable',()=>{
 // Citrus box advertisement: little room between the box and the icons, so the label size used to drop.
 const citrus={...box,outline1000:[[184,427],[804,444],[804,620],[327,649],[184,596]],
  edges1000:[{axis:'width',start:[327,649],end:[804,620]},{axis:'depth',start:[184,596],end:[327,649]},{axis:'height',start:[804,444],end:[804,620]}],
  protected1000:[[219,290,790,312],[86,679,215,794],[309,679,429,794],[513,679,665,794],[736,679,947,794],[78,811,939,862]]};
 const plan=placeArrows(normalizeLandmarkProposal(citrus,{specType:'rectangular'}),request(),W,H);assert.ok(plan);
 for(const p of plan.planned)assert.ok((p.font??plan.font)>=W*.03,p.axis+' '+((p.font??plan.font)/W).toFixed(3));
});
test('a label wider than its arrow never touches the end bars',()=>{
 let checked=0;
 for(const s of [.3,.4,.5,.6,.8,1]){
  const q=([x,y])=>[Math.round(500+(x-500)*s),Math.round(480+(y-480)*s)];
  const small={...box,outline1000:box.outline1000.map(q),edges1000:box.edges1000.map(e=>({...e,start:q(e.start),end:q(e.end)}))};
  const plan=placeArrows(normalizeLandmarkProposal(small,{specType:'rectangular'}),request(),W,H);if(!plan)continue;
  for(const {a,b,label:[x,y,w,h],split} of plan.planned){if(split)continue;checked++;
   const l=Math.hypot(b[0]-a[0],b[1]-a[1]),n=[-(b[1]-a[1])/l,(b[0]-a[0])/l];
   for(const p of [a,b])for(let t=-.32;t<=.32;t+=.02){const c=[p[0]+n[0]*t*plan.font,p[1]+n[1]*t*plan.font];assert.ok(!(c[0]>x&&c[0]<x+w&&c[1]>y&&c[1]<y+h),'scale '+s);}
  }
 }
 assert.ok(checked>6);
});
// Landmarks the vision model returned for a real parcel box advertisement on 2026-12-26.
const parcel={located:true,clean:true,outline1000:[[63,427],[431,365],[932,424],[931,576],[566,697],[67,576]],
 edges1000:[{axis:'width',start:[67,576],end:[566,697]},{axis:'depth',start:[566,697],end:[931,576]},{axis:'height',start:[932,424],end:[931,576]}],
 protected1000:[[72,31,942,141],[87,149,954,358],[78,462,522,670],[602,467,921,641],[20,719,989,844],[150,833,845,910]],inset1000:null};
test('lettering printed on a slanted face does not cost a wide box its arrows',()=>{
 const landmarks=normalizeLandmarkProposal(parcel,{specType:'rectangular'}),plan=placeArrows(landmarks,request(),W,H,undefined,()=>1);assert.ok(plan);
 assert.deepEqual(plan.planned.map(p=>p.axis).sort(),['depth','height','width']);
 for(const p of plan.planned)assert.ok((p.font??plan.font)>=W*.03,p.axis);
 // The same boxes over busy pixels may be an advertising badge, which is never covered.
 assert.equal(placeArrows(landmarks,request(),W,H,undefined,()=>40),null);
});
test('a fold line reported for a hidden lower edge becomes that lower edge, and nothing else moves',()=>{
 // Real tomato box advertisement on 2026-12-26: a tomato covered the lower right corner.
 const tomato={located:true,clean:true,outline1000:[[148,377],[187,366],[369,352],[834,400],[830,614],[303,659],[148,574]],
  edges1000:[{axis:'width',start:[303,429],end:[834,400]},{axis:'depth',start:[148,574],end:[303,659]},{axis:'height',start:[148,377],end:[148,574]}],
  protected1000:[[186,42,824,131],[51,148,969,258],[55,758,947,838]],inset1000:null},spec={specType:'rectangular'};
 const fixed=normalizeLandmarkProposal(tomato,spec);assert.ok(fixed);
 assert.deepEqual(fixed.edges,[{axis:'width',start:[.303,.659],end:[.83,.614]},{axis:'depth',start:[.148,.574],end:[.303,.659]},{axis:'height',start:[.148,.377],end:[.148,.574]}]);
 assert.ok(placeArrows(fixed,request(),W,H));
 // A line across the middle of the face is not a fold line, so it is still refused.
 assert.equal(normalizeLandmarkProposal({...tomato,edges1000:[{axis:'width',start:[303,560],end:[834,520]},...tomato.edges1000.slice(1)]},spec),null);
 assert.deepEqual(normalizeLandmarkProposal(box,spec).edges[0],{axis:'width',start:[.252,.54],end:[.52,.62]});
});
test('one misread edge is looked at once more, inside the same reservation, without another image',async()=>{
 const wrong={...box,edges1000:[{axis:'width',start:[400,450],end:[600,450]},...box.edges1000.slice(1)]},calls=[];let looks=0;
 const adapter=adapterWith({calls}),fetchImpl=adapter.fetchImpl;
 adapter.fetchImpl=async(url,options)=>{const response=await fetchImpl(url,options);
  if(String(url).includes('/images/')||JSON.parse(options.body).response_format.json_schema.name!=='dimension_landmarks_v2'||looks++)return response;return reply(wrong);};
 const r=await run(adapter,request());assert.equal(r.dimensionOverlay.mode,'arrows');assert.equal(calls.filter(c=>c==='image').length,1);assert.equal(looks,2);
});
test('numbers still reach a busy advertisement and the service reserves the worst supplier cost',async()=>{
 const noise=Buffer.alloc(W*H*3);for(let i=0;i<noise.length;i++)noise[i]=(i*7919)%251;
 const busy=await sharp(noise,{raw:{width:W,height:H,channels:3}}).png().toBuffer(),{drawMeasuredDimensions}=await import('../server/computed-dimensions.mjs');
 const r=await drawMeasuredDimensions({request:request(),result:{bytes:busy,sha256:sha(busy),width:W,height:H,cost:{microUsd:1}},source:null,attemptId:'attempt-0002',assist:async()=>{throw Error('lost');},Failure:ProviderFailure});
 assert.equal(r.dimensionOverlay.mode,'numbers');
 const {readFileSync}=await import('node:fs');for(const file of ['../server/generation-service.mjs','../server/cloud/generation-base.mjs']){const text=readFileSync(new URL(file,import.meta.url),'utf8');assert.ok(text.includes(String(dimensionHoldMicros('inset')))&&text.includes(String(dimensionHoldMicros('main'))));}
});
