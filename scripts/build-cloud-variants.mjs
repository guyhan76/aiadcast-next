// Keep the PostgreSQL variants aligned with the tested local billing/auth rules.
// Async database calls are generated; storage, lifecycle and deployment remain explicit.
import ts from 'typescript-compiler';
import {readFileSync,writeFileSync as persistFile,mkdirSync} from 'node:fs';
const check=process.argv.includes('--check');
const writeFileSync=(target,contents)=>{if(check){if(readFileSync(target,'utf8')!==contents)throw Error('STALE_CLOUD_VARIANT: '+target.pathname.split('/').at(-1));}else persistFile(target,contents);};
const root=new URL('../',import.meta.url),out=new URL('server/cloud/',root);
mkdirSync(out,{recursive:true});
const read=name=>readFileSync(new URL('server/'+name+'.mjs',root),'utf8');
const pure=new Set(['motionAdReady','period','budgetPeriod','available','view','require']);
const methods=new Set(['releaseLostVideo','settleOpenVideos','detailPagePlanStatus','annualSwitch','changeAnnualSwitch','recordDelivery','restoreDelivery','reserveOperatingCost','settleOperatingCost','flagUncertainCost','sharedBudget','initializeSharedWallet','applySubscriptionCredits','videoQuote','batchSummary','selectiveRequestStatus','createSelectiveEdit','createUploadedEdit','externalBudget','supplierBudget','reserveSupplierBudget','exactTextTrial','requestStatus','linkRow','linkStatusIfPresent','linkStatus','requestLinkEmail','completeLink','cancelLink','claimNativeGoogle','approveNativeGoogle','pollNativeGoogle','kakaoLaunch','kakaoSession','receiveKakao','pollKakao','startKakao','finishKakao','startGoogle','claimGoogle','completeGoogle','finishGoogle','defectEvidence','creditQuote','reportDefect','reviewDefect','approvedDemoMember','budgetForPeriod','budgetLimit','monthApproval','effectiveBudget','effectiveCap','validateMonthAllocation','activateOctoberBudget','octoberApproval','close','transaction','job','jobView','wallet','event','recordVerifiedPurchase','reserve','markReady','accept','releaseInside','release','refundConfirmedDefect','expire','beginAttempt','markAttemptUncertain','settleAttempt','budget','provision','setBudget','setAllocation','issueInvite','login','createSession','authenticate','logout','setRole','revoke','list','project','save','increaseBudget','recordTestPurchase','status','storeAsset','asset','history','create','reject','assist','waitForIdle','user','audit','overview','grant','prepareTest','allocate','request','verify','exchange','ownerReady','bootstrapOwner','signup','signIn','byTicket','launch','serialize','settle','confirm','service']);
const factory=ts.factory;
function hasAwait(node){let yes=false;function walk(n){if(ts.isAwaitExpression(n)){yes=true;return;}if(n!==node&&(ts.isFunctionLike(n)||ts.isClassDeclaration(n)))return;ts.forEachChild(n,walk);}walk(node);return yes;}
function asyncModifiers(modifiers){return modifiers?.some(m=>m.kind===ts.SyntaxKind.AsyncKeyword)?modifiers:[...(modifiers??[]),factory.createModifier(ts.SyntaxKind.AsyncKeyword)];}
function transform(source){
 const file=ts.createSourceFile('cloud.mjs',source,ts.ScriptTarget.Latest,true,ts.ScriptKind.JS);
 const result=ts.transform(file,[context=>{
  function visit(node){
   if(ts.isAwaitExpression(node))return factory.updateAwaitExpression(node,ts.visitNode(node.expression,visit));
   let n=ts.visitEachChild(node,visit,context);
   if(ts.isMethodDeclaration(n)&&!pure.has(n.name.getText(file)))n=factory.updateMethodDeclaration(n,asyncModifiers(n.modifiers),n.asteriskToken,n.name,n.questionToken,n.typeParameters,n.parameters,n.type,n.body);
   if(ts.isArrowFunction(n)&&hasAwait(n.body))n=factory.updateArrowFunction(n,asyncModifiers(n.modifiers),n.typeParameters,n.parameters,n.type,n.equalsGreaterThanToken,n.body);
   if(ts.isFunctionExpression(n)&&hasAwait(n.body))n=factory.updateFunctionExpression(n,asyncModifiers(n.modifiers),n.asteriskToken,n.name,n.typeParameters,n.parameters,n.type,n.body);
   if(ts.isFunctionDeclaration(n)&&n.body&&hasAwait(n.body))n=factory.updateFunctionDeclaration(n,asyncModifiers(n.modifiers),n.asteriskToken,n.name,n.typeParameters,n.parameters,n.type,n.body);
   if(ts.isCallExpression(n)){
    const prop=ts.isPropertyAccessExpression(n.expression)?n.expression.name.text:null;
    if(prop==='map'&&n.arguments.some(a=>ts.isArrowFunction(a)&&a.modifiers?.some(m=>m.kind===ts.SyntaxKind.AsyncKeyword)))return factory.createAwaitExpression(factory.createCallExpression(factory.createPropertyAccessExpression(factory.createIdentifier('Promise'),'all'),undefined,[n]));
    const dbCall=['get','all','run','exec'].includes(prop)&&n.expression.expression.getText(file).includes('.db');
    const nativeServerClose=prop==='close'&&n.expression.expression.getText(file)==='server';
    if(dbCall||(!nativeServerClose&&methods.has(prop))||(ts.isIdentifier(n.expression)&&['service','readinessMeasure'].includes(n.expression.text)))return factory.createAwaitExpression(n);
   }
   return n;
  }return node=>ts.visitNode(node,visit);
 }]);
 let text=ts.createPrinter().printFile(result.transformed[0]);result.dispose();
 // An original await still wraps the generated awaited database call.
 text=text.replace(/await await /g,'await ');
 return '// Generated by scripts/build-cloud-variants.mjs. Keep local business rules in sync.\n'+text;
}
function classText(name,kind){const text=read(name),file=ts.createSourceFile(name,text,ts.ScriptTarget.Latest,true,ts.ScriptKind.JS);return file.statements.find(s=>ts.isClassDeclaration(s)&&s.name.text===kind).getText(file);}
function constructorToInitialize(text,body){const file=ts.createSourceFile('class',text,ts.ScriptTarget.Latest,true,ts.ScriptKind.JS),node=file.statements.find(ts.isClassDeclaration),ctor=node.members.find(ts.isConstructorDeclaration);return text.slice(0,ctor.pos)+'\n'+body+text.slice(ctor.end);}
let s=classText('billing','BillingLedger');
s=constructorToInitialize(s,`async initialize(db,now=()=>Date.now()) { this.db=db; await this.db.exec(readFileSync(new URL('../billing.sql',import.meta.url),'utf8')); this.now=now;this.externalBudget=()=>readExternalSupplierBudget(db,this.budgetOwner); return this; }`);
const file=ts.createSourceFile('billing',s,ts.ScriptTarget.Latest,true,ts.ScriptKind.JS),tx=file.statements.find(ts.isClassDeclaration).members.find(m=>m.name?.getText(file)==='transaction');
s=s.slice(0,tx.pos)+'\nasync transaction(fn){return this.db.transaction(fn);}\n'+s.slice(tx.end);
writeFileSync(new URL('billing-base.mjs',out),transform(`import {imageCredits} from '../../src/pricing.ts';import {readExternalSupplierBudget} from '../external-supplier-budget.mjs';import {cumulativeBudgetView} from '../cumulative-budget.mjs';import {readFileSync} from 'node:fs';const active=['reserved','running','uncertain','ready'];const reasons=['system_error','quality_failed','customer_rejected','cancelled','preview_expired'];function identifier(v){if(typeof v!=='string'||!v.trim()||v.length>240)throw Error('Invalid identifier');}function integer(v,min=1){if(!Number.isSafeInteger(v)||v<min||v>1e9)throw Error('Invalid amount');}\n${s}`));
s=classText('beta-store','BetaStore');
let ctor=s.slice(s.indexOf('  this.db.exec('),s.indexOf('\n transaction(fn)'));
ctor=ctor.replace(/\n }\s*$/,'').replace(/this\.db\.close\(\)/g,'this.db.close()');
s=constructorToInitialize(s,`async initialize(db,{monthlyBudgetMicros=0,now=()=>Date.now()}={}){ if(!Number.isSafeInteger(monthlyBudgetMicros)||monthlyBudgetMicros<0||monthlyBudgetMicros>100000000)throw Error('INVALID_BETA_BUDGET');this.db=db;this.now=now;${ctor};return this;}`);
s=s.replace(/transaction\(fn\)\{[^\n]+\}/,'transaction(fn){return this.db.transaction(fn);}');
const helpers=`import {correctedOctoberOwnerLimit} from '../october-admin-budget.mjs';import {randomBytes,randomUUID,createHash} from 'node:crypto';import {ApiFailure} from '../generation-service.mjs';const digest=v=>createHash('sha256').update(v).digest('hex');const code=()=>randomBytes(32).toString('base64url');const validId=id=>typeof id==='string'&&/^[A-Za-z0-9_-]{8,100}$/.test(id);const fail=(c,s=400)=>{throw new ApiFailure(c,s)};`;
writeFileSync(new URL('beta-store-base.mjs',out),transform(helpers+s));
s=classText('generation-service','GenerationService');
const source=read('generation-service'),f=ts.createSourceFile('gen',source,ts.ScriptTarget.Latest,true,ts.ScriptKind.JS),c=f.statements.find(n=>ts.isClassDeclaration(n)&&n.name.text==='GenerationService').members.find(ts.isConstructorDeclaration);
let body=c.body.getText(f).slice(1,-1);
body=body.slice(body.indexOf('    this.db = this.ledger.db;')).replace("bytes BLOB NOT NULL",'bytes INTEGER NOT NULL');
s=constructorToInitialize(s,`async initialize({db,adapter,assistantAdapter,assistantEnabled=false,enabled=false,budgetMicros=0,providerConfigured=false,testCredits=3,managedBudgetIncrease=false,budgetForPeriod,now=()=>Date.now()}={}){if(!Number.isSafeInteger(budgetMicros)||budgetMicros<0||budgetMicros>100000000||!Number.isSafeInteger(testCredits)||testCredits<0||testCredits>30)throw Error('INVALID_CLOUD_CONFIG');this.unlock=()=>{};this.ledger=await new BillingLedger().initialize(db,now);${body};return this;}`);
s=s.replace('ORDER BY rowid DESC','ORDER BY request_id DESC');
const imports=`import {productEditDescriptors} from '../edit-product-evidence.mjs';import {checkoutOffers,billingAnniversary,imageCredits} from '../../src/pricing.ts';import {activeVideoProvider} from '../higgsfield-video.mjs';import {quotedVideoProvider} from '../quoted-video.mjs';import {seedanceConfig,seedancePayload,seedanceTask,seedanceMovie} from '../seedance-video.mjs';import {videoDurationPrices} from '../video-duration-prices.mjs';import {planAdBatch,validCarouselBatch} from '../automatic-image-skills.mjs';import {carouselBatchReview} from '../carousel-review.mjs';import {verifiedPreservation} from '../../src/selective-preservation.ts';import {batchPrice,validBatch} from '../../src/batch-price.ts';import {prepareSelectiveEdit,finalizeSelectiveEdit} from '../selective-image-edit.mjs';import {parseVectorRepairPrompt} from '../../src/dimension-vector-request.mjs';import {submissionStage} from '../submission-observation.mjs';import {readinessMeasure} from '../readiness-observation.mjs';import {generationMatchKey} from '../../src/generation-match.ts';import {supportsImageMedia,imageMediaType} from '../../src/image-media.ts';import {validAiDimensionReview} from '../../src/ai-dimension-display.ts';import {validateCoordinateReview} from '../coordinate-dimension-generation.mjs';import {preparePlanarSource,requestPlanarRatio} from '../planar-proportion.mjs';import {randomUUID} from 'node:crypto';import {BillingLedger} from './billing-base.mjs';import {normalizeGenerationRequest,ApiFailure} from '../generation-service.mjs';import {GENERATION_SIZES,IMAGE_MODEL,IMAGE_REVISION,hashBytes,parseSourceAsset,ProviderFailure,generationFailureDiagnostic} from '../openai-image-adapter.mjs';import {normalizeAssistantRequest,assistantMaxHoldMicros,TEXT_MODEL,TEXT_MAX_HOLD_MICROS} from '../text-assistant.mjs';const LOCAL_USER='aiadcast-next-local-developer';const MODEL_COST_HOLD_MICROS=500000;const fail=(c,s)=>{throw new ApiFailure(c,s)};function identifier(v){return typeof v==='string'&&/^[A-Za-z0-9_-]{8,100}$/.test(v);}`;
writeFileSync(new URL('generation-base.mjs',out),transform(imports+s));
for(const [name,kind] of [['kakao-auth','KakaoAuth'],['google-auth','GoogleAuth'],['email-auth','EmailAuth'],['password-auth','PasswordAuth'],['test-checkout','TestCheckout'],['admin-api','AdminApi']]){
 let t=read(name).replace("from './generation-service.mjs'","from '../generation-service.mjs'").replace("from '../src/pricing.ts'","from '../../src/pricing.ts'");
 const af=ts.createSourceFile(name,t,ts.ScriptTarget.Latest,true,ts.ScriptKind.JS),cl=af.statements.find(ts.isClassDeclaration),constructor=cl.members.find(ts.isConstructorDeclaration);
 t=t.slice(0,constructor.pos)+'\nasync initialize'+constructor.getText(af).slice('constructor'.length,-1)+'return this;}'+t.slice(constructor.end);
 if(kind==='AdminApi'){
  t=t.replace('const jobs=[],users=members.map','const instances=await Promise.all(members.map(u=>this.service(u)));const jobs=[],users=members.map');
  t=t.replace('members.some(u=>this.service(u).providerConfigured)','instances.some(s=>s.providerConfigured)').replace('members.some(u=>this.service(u).enabled)','instances.some(s=>s.enabled)');
  t=t.replace('ORDER BY u.rowid','ORDER BY u.id').replace('created DESC,rowid DESC','created DESC,id DESC');
 }
 writeFileSync(new URL(name+'-base.mjs',out),transform(t));
}
s=read('beta-server');s=s.slice(0,s.indexOf('export function betaConfig'));
s=s.replace("import {recommendationPolicyFromEnv} from './recommendations/policy-config.mjs';",'');
s=s.replace("from './readiness-observation.mjs'","from '../readiness-observation.mjs'");
s=s.replace("from './submission-observation.mjs'","from '../submission-observation.mjs'");
s=s.replace("from './request-limit.mjs'","from '../request-limit.mjs'");
s=s.replace("from './product-import.mjs'","from '../product-import.mjs'");
s=s.replace("from './shortform-render.mjs'","from '../shortform-render.mjs'");
s=s.replace("from './build-info.mjs'","from '../build-info.mjs'");
s=s.replace("from './kakao-talk-page.mjs'","from '../kakao-talk-page.mjs'");
s=s.replaceAll("from './google-return-page.mjs'","from '../google-return-page.mjs'");
s=s.replace("from './play-billing.mjs'","from '../play-billing.mjs'");
s=s.replace("from './demo-support.mjs'","from '../demo-support.mjs'");
s=s.replace("from './vision-evaluation/single-box-service.mjs'","from '../vision-evaluation/single-box-service.mjs'").replace("from './vision-evaluation/service.mjs'","from '../vision-evaluation/service.mjs'").replace("from './vision-evaluation/ledger.mjs'","from '../vision-evaluation/ledger.mjs'");
s=s.replace("import {BetaStore} from './beta-store.mjs';",'').replace("import {GenerationService,ApiFailure} from './generation-service.mjs';","import {ApiFailure} from '../generation-service.mjs';");
s=s.replace("import {OpenAIImageAdapter,ProviderFailure} from './openai-image-adapter.mjs';","import {ProviderFailure} from '../openai-image-adapter.mjs';");
s=s.replace("import {assistCopy} from './text-assistant.mjs';",'').replace("import {accountConfiguration} from './account-providers.mjs';",'');
s=s.replace("from './kakao-auth.mjs'","from './kakao-auth-base.mjs'");
s=s.replace("from './google-auth.mjs'","from './google-auth-base.mjs'");
s=s.replace("from './email-auth.mjs'","from './email-auth-base.mjs'").replace("from './password-auth.mjs'","from './password-auth-base.mjs'").replace("from './test-checkout.mjs'","from './test-checkout-base.mjs'").replace("from './admin-api.mjs'","from './admin-api-base.mjs'");
s=s.replace("const service=user=>{if(!services.has(user.id))services.set(user.id,serviceFactory(user));const instance=services.get(user.id);instance.adminTestUnlimited=user.role==='admin';instance.initializeSharedWallet();instance.applySubscriptionCredits();return instance;};","const service=async user=>{if(!services.has(user.id))services.set(user.id,Promise.resolve().then(()=>serviceFactory(user)));const instance=await services.get(user.id);instance.adminTestUnlimited=user.role==='admin';await instance.initializeSharedWallet();await instance.applySubscriptionCredits();return instance;};");
s=s.replace("{mode:'invite-beta',commercialReady:false}","{mode:'invite-beta',ready:true,storage:'supabase',commercialReady:false}");
s=s.replace('new KakaoAuth(store,','await new KakaoAuth().initialize(store,');
s=s.replace('new GoogleAuth(store,','await new GoogleAuth().initialize(store,');
s=s.replace('new EmailAuth(store,','await new EmailAuth().initialize(store,').replace('new PasswordAuth(store,','await new PasswordAuth().initialize(store,').replace('new TestCheckout(store,','await new TestCheckout().initialize(store,').replace('new AdminApi(store,','await new AdminApi().initialize(store,');
s=s.replace('[...services.values()].map(s=>s.close())','[...services.values()].map(async s=>(await s).close())');
writeFileSync(new URL('http-base.mjs',out),transform(s));
console.log(check?'PostgreSQL async variants match local business rules.':'PostgreSQL async business-rule variants refreshed.');
