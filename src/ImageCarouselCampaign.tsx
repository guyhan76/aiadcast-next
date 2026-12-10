import {carouselPromptLimit,promptCardCount} from './carousel-authoring';
import {CarouselEditor} from './CarouselEditor';
import {carouselReadiness,planCarousel,UnconfirmedCarouselPlan} from './carousel-planner';
import {validStoryPlan,validStoryReferences,isCarouselFormat,carouselFormat,carouselFormats} from './story-carousel';
import {referenceAssets} from './model';
import {photoRole} from './photo-roles';
import {BatchConfirmation} from './BatchConfirmation';
import {batchPrice,type BatchPrice} from './batch-price';
import './ad-batch.css';
import './result-set.css';
import {DimensionDisplayChoice} from './DimensionDisplayChoice';
import {InputExampleGuide} from './InputExampleGuide';
import {AdFieldPicker} from './AdFieldPicker';
import {RegulatoryNotice,useRegulatoryCheck} from './RegulatoryNotice';
import type {WizardDraft} from './workspace-draft';
import {DimensionInputs} from './DimensionInputs';
import {useUiLanguage} from './ui-language';
import {useId,useState,useLayoutEffect,useRef,useEffect} from 'react';
import {Sparkles} from 'lucide-react';
import type {Project,FooterField} from './model';
import {dimensionAxes,isServiceCategory,restoreDraftProfile} from './product';
import type {SpecType} from './product';
import {newGenerationIssues,photoGenerationDraft} from './generation';

import {industryKindFor,type IndustryKind} from './industry';
import {campaignFieldExamples} from './campaign-field-examples';
import {carouselText,withCarouselText,creativeSettings,withCreative} from './creative';
import {ReferencePhotos} from './ReferencePhotos';
import {PhotoUsage} from './PhotoUsage';
import {betaSession} from './beta-session';
import './create-campaign.css';

import {carouselQuantity} from './carousel-quantity';
import {CarouselTextInput} from './CarouselTextInput';
import {starterProject,prepareCampaign,automaticDimensionDraft} from './consumer-campaign';
const carouselPlacementLabels={
 '1:1':['링크드인 · 페이스북 피드','LinkedIn · Facebook feed'],
 '4:5':['인스타그램 이미지 피드','Instagram image feed'],
 '9:16':['틱톡 세로 이미지','TikTok vertical images']
} as const;
const confirmedCarousel=(project:Project,count:number)=>project.requestedImageCount===count&&validStoryPlan(project.storyPlan,count)&&
 validStoryReferences(project.storyPlan,referenceAssets(project).map(asset=>({id:asset.sha256,purpose:photoRole(project,asset.sha256)})));
export function ImageCarouselCampaign({onReady,onNew,draft,onDraft}:{onNew:()=>void;onReady:(p:Project,price:BatchPrice)=>Promise<void>;draft?:WizardDraft;onDraft:(draft:WizardDraft)=>void}){
 const {language,t,text}=useUiLanguage(),id=useId();
 const [project,setProject]=useState(()=>{
  const input=draft?{...draft.project,productProfile:restoreDraftProfile(draft.project.productProfile)}:{...starterProject('other'),locale:language};
  return automaticDimensionDraft(photoGenerationDraft({...input,storyCarousel:true,storyPlan:draft?.carouselPlanReviewed&&input.storyCarousel?input.storyPlan:undefined,resultSet:undefined,
   dimensionControl:undefined,format:input.storyCarousel&&isCarouselFormat(input.format)?input.format:carouselFormat}));
 });
 const inactivePrompt=useRef(draft?.inactiveCarouselPrompt??'');
 const submitting=useRef(false),photoImporting=useRef(false),live=useRef(true);
 const planning=useRef<AbortController|null>(null);
 useEffect(()=>{
  live.current=true;
  const cancel=()=>planning.current?.abort();
  window.addEventListener('aiadcast-session-change',cancel);
  return()=>{live.current=false;cancel();window.removeEventListener('aiadcast-session-change',cancel);};
 },[]);
 const [confirmation,setConfirmation]=useState<{project:Project;price:BatchPrice;token:string|undefined}>();
 const [receipt,setReceipt]=useState<UnconfirmedCarouselPlan>();
 const [checkingServer,setCheckingServer]=useState(false);
 const [submissionSlow,setSubmissionSlow]=useState(false);
 const [chosen,setChosen]=useState(draft?.industryChosen ?? !!draft),[error,setError]=useState(''),[submittingBusy,setSubmittingBusy]=useState(false),[photosBusy,setPhotosBusy]=useState(false),[photoImportIssue,setPhotoImportIssue]=useState('');
 const [kind,setKind]=useState<IndustryKind|undefined>(() => {
  if (draft?.industryKind) return draft.industryKind;
  if (!chosen) return undefined;
  return industryKindFor(project.productProfile.category);
 });
 const busy=submittingBusy||photosBusy;
 // 법규 안내: 규제 업종이면 안내를 확인하기 전까지 광고 생성을 막습니다.
 const noticeContext=project.productProfile.industryDetail ? '업종: '+project.productProfile.industryDetail : project.productProfile.material;
 const [regulatoryOk,confirmRegulatory]=useRegulatoryCheck(project.productProfile.category,noticeContext);
 useLayoutEffect(()=>{onDraft?.({project,step:0,industryChosen:chosen,industryKind:kind,carouselPlanReviewed:!!project.storyPlan,inactiveCarouselPrompt:inactivePrompt.current});},[project,chosen,kind,onDraft]);

 const service=kind ? kind==='service' : isServiceCategory(project.productProfile.category);
 const examples=campaignFieldExamples[language][service?'service':'product'];
 const axes=dimensionAxes(project.productProfile),settings=creativeSettings(project),copy=project.copy[project.locale];
 const aiDimensionChoice=!project.dimensionControl&&project.generation.mode==='creative';
 const dimensionsVisible=aiDimensionChoice?(project.dimensionAnnotation?.mode??'none')!=='none':project.dimensions.visible;
 function change(fn:(p:Project)=>Project){if(submitting.current)return;setProject(p=>({...fn(p),storyPlan:undefined}));setConfirmation(undefined);setError('');setReceipt(undefined);}
 function photoBusyChanged(value:boolean){photoImporting.current=value;setPhotosBusy(value);}
 function setCopy(field:'title'|'description'|FooterField,value:string){change(p=>({...p,copy:{...p.copy,[p.locale]:{...p.copy[p.locale],[field]:value}}}));}
 function setDimensionUse(on:boolean){
  change(p=>{
   if((dimensionAxes(p.productProfile).length>0)===on)return p;
   const ai=p.generation.mode==='creative',visible=on;
   return {...p,productProfile:{...p.productProfile,specType:on?'rectangular':'none'},generation:{...p.generation,dimensionBased:false,planarSourceHash:undefined},dimensions:{...p.dimensions,visible,lines:ai&&visible},...(!on?{dimensionControl:undefined}:{}),...(ai?{dimensionAnnotation:{method:'ai' as const,mode:visible?'main' as const:'none' as const,snapshot:''}}:!on&&p.dimensionAnnotation?{dimensionAnnotation:{method:p.dimensionAnnotation.method,mode:'none' as const,snapshot:''}}:{})};
  });
 }
 function setDimensionVisibility(visible:boolean){
  change(p=>{
   if(p.generation.mode!=='creative')return {...p,dimensions:{...p.dimensions,visible}};
   const mode=visible?(p.dimensionAnnotation?.mode==='inset'?'inset':'main'):'none';
   return {...p,dimensionAnnotation:{method:'ai',mode,snapshot:''},dimensions:{...p.dimensions,visible,lines:visible}};
  });
 }
 async function submit(){
  if(submitting.current||photoImporting.current||busy)return;
  const basicProduct=!kind&&project.productProfile.category==='other'&&referenceAssets(project).some(photo=>photoRole(project,photo.sha256)==='subject');
  if(!chosen&&!basicProduct){setError(t('광고 분야를 선택해주세요.','Choose your industry.'));document.getElementById(id+'-industry')?.focus();return;}
  if(!regulatoryOk){setError(t('1번 광고 분야의 법규 안내를 확인해주세요.','Review the industry notice in step 1.'));return;}
  if(!project.productName.trim()||!project.productProfile.material.trim()){setError(t('상품·서비스 이름과 상세설명을 입력해주세요.','Enter the name and description.'));document.getElementById(id+(!project.productName.trim()?'-name':'-description'))?.focus();return;}
  if(settings.copyMode==='manual'&&!copy.title.trim()){setError(t('직접 사용할 광고 제목을 입력해주세요.','Enter your advertising headline.'));document.getElementById(id+'-headline')?.focus();return;}
  if(settings.carouselPrompt!==undefined&&!settings.carouselPrompt.trim()){setError(t('사용할 프롬프트를 입력해주세요.','Enter your carousel prompt.'));document.getElementById(id+'-prompt')?.focus();return;}
  const prepared=prepareCampaign(photoGenerationDraft(project)),issues=newGenerationIssues(prepared);
  if(issues.length){setError(!prepared.product&&photoImportIssue?photoImportIssue:issues.map(text).join(' '));if(!prepared.product)document.getElementById(id+'-photos')?.focus();return;}
  submitting.current=true;setSubmittingBusy(true);setError('');
  const token=betaSession()?.token,controller=new AbortController();
  planning.current=controller;setCheckingServer(true);
  try{
   const extra=carouselText(project,'request');
   const description=carouselText(project,'description');
   const count=settings.carouselPrompt===undefined?carouselQuantity(extra,description):promptCardCount(settings.carouselPrompt,extra,description);
   const status=await carouselReadiness(controller.signal);
   controller.signal.throwIfAborted();setCheckingServer(false);
   if(token!==betaSession()?.token||!live.current)return;
   if(status.generation.batchVersion!==1)throw Error('BATCH_UNAVAILABLE');
   if(!status.generation.enabled&&status.generation.reason!=='NO_TEST_CREDITS')throw Error(status.generation.reason??'GENERATION_DISABLED');
   const minimum=batchPrice(status.wallet,count==='auto'?2:count);
   if(minimum.creditsAfter<0){setConfirmation({project:prepared,price:minimum,token});return;}
   if(prepared.storyPlan&&confirmedCarousel(prepared,prepared.storyPlan.cards.length)){
    setConfirmation({project:prepared,price:batchPrice(status.wallet,prepared.storyPlan.cards.length),token});return;
   }
   if(status.assistant?.available===false)throw Error(status.assistant.reason??'ASSISTANT_DISABLED');
   const intent=receipt?.mayRestart?{restart:receipt.requestId}:receipt?'check':'create';
   const storyPlan=await planCarousel(prepared,controller.signal,count,prepared.format,intent);
   if(token!==betaSession()?.token||!live.current)return;
   setReceipt(undefined);
   const resolved=storyPlan.cards.length;
   setProject(p=>({...p,storyPlan,requestedImageCount:resolved}));
   setConfirmation({project:{...prepared,storyPlan,requestedImageCount:resolved},price:batchPrice(status.wallet,resolved),token});
  }catch(e){
   if(!controller.signal.aborted&&token===betaSession()?.token&&live.current){
    if(e instanceof UnconfirmedCarouselPlan)setReceipt(e);
    else if(!(e instanceof Error&&e.message==='CAROUSEL_READINESS_UNAVAILABLE'))setReceipt(undefined);
    showError(e);
   }
  }finally{planning.current=null;submitting.current=false;if(live.current){setCheckingServer(false);setSubmittingBusy(false);}}
 }
 function showError(e:unknown){
  const code=e instanceof Error?e.message:'';
  const message:Record<string,[string,string]>={
   CAROUSEL_PLAN_UNCONFIRMED:['이전 분석에서 구성안을 받지 못했습니다. 아래 버튼을 누르면 현재 입력으로 다시 분석합니다.','The previous analysis returned no usable plan. Request a new analysis using the current details.'],
   CAROUSEL_READINESS_UNAVAILABLE:['서버 준비 상태를 확인하지 못했습니다. 이번에는 구성 분석을 요청하지 않았습니다. 다시 눌러주세요.','Could not check server readiness. No plan was requested this time. Please retry.'],
   CAROUSEL_PLAN_RECEIPT_PENDING:['구성안 응답을 확인하지 못했습니다. ‘기존 요청 확인’을 눌러주세요.','The plan result is pending. Check the existing request again.'],
   INVALID_WALLET:['이용권 잔액을 확인하지 못해 구성 분석을 시작하지 않았습니다. 다시 눌러주세요.','Could not verify your balance. No plan was requested. Please retry.'],
   INVALID_ASSISTANT_REQUEST:['구성안에 보낼 입력을 확인해주세요. 설명 길이와 첨부 사진을 확인한 뒤 다시 시도해주세요.','Check the description length and attached photos before requesting a plan.'],
   CAROUSEL_PLAN_CHANGED:['이전 요청이 바뀌었습니다. 현재 입력으로 구성 상태를 확인해주세요.','The previous request changed. Check the current plan status.'],
   CAROUSEL_PROMPT_LINE_TOO_LONG:['장별 직접 문구는 제목 60자, 본문 140자, 장면 360자까지 입력해주세요.','Use up to 60 characters for each caption, 140 for body copy and 360 for the scene.'],
   INVALID_IMAGE_COUNT:['캐러셀은 2~10장으로 만들 수 있어요. 입력한 캐러셀 장수를 확인해주세요.','Request between 2 and 10 carousel cards.'],
   BUDGET_NOT_AVAILABLE:['생성 예산이 부족합니다. 관리자에게 확인해주세요. 추가 결제로 해결되지 않습니다.','Generation budget is unavailable. Contact your administrator.'],
   SUBMISSION_STATUS_UNCERTAIN:['접수 확인이 지연되고 있습니다. 내 프로젝트에서 진행 상태를 확인해주세요. 같은 광고를 다시 생성하지 마세요.','Submission confirmation is delayed. Check My Projects for its status. Do not submit the same ad again.'],
   CREDIT_QUOTE_CHANGED:['잔액이 변경되었습니다. 광고 생성을 다시 눌러 최신 금액을 확인해주세요.','Your balance changed. Check the updated amount before generating.'],
   GENERATION_ALREADY_RUNNING:['다른 광고를 생성 중입니다. 완료 후 다시 시도해주세요.','Another generation is running. Try again when it finishes.'],
   STORAGE_CAPACITY_UNAVAILABLE:['이미지를 저장할 서버 공간이 부족합니다. 관리자에게 문의해주세요.','Server storage is full. Contact your administrator.'],
   NO_TEST_CREDITS:['잔여 크레딧이 부족합니다.','Insufficient credits.'],
   ASSISTANT_DISABLED:['캐러셀 구성 기능을 준비 중입니다. 관리자에게 문의해주세요.','Carousel planning is not available yet. Contact your administrator.'],
   PROVIDER_NOT_CONFIGURED:['AI 연결을 준비 중입니다. 관리자에게 문의해주세요.','The AI connection is not ready. Contact your administrator.'],
   ASSISTANT_ALREADY_RUNNING:['구성안을 만들고 있습니다. 잠시 후 다시 확인해주세요.','Your plan is being prepared. Please check again shortly.'],
   PROVIDER_RATE_LIMITED:['요청이 많아 잠시 지연되고 있습니다. 잠시 후 다시 시도해주세요.','The service is busy. Please retry shortly.'],
   PROVIDER_INVALID_RESPONSE:['구성안을 받지 못했습니다. 다시 시도해주세요.','Could not read the plan. Please retry.'],
   PROVIDER_INCOMPLETE_RESPONSE:['구성안이 완성되지 않았습니다. 다시 시도해주세요.','The plan was incomplete. Please retry.'],
   CLINICAL_SOURCE_UNCONFIRMED:['시술별 전후 사진과 도식을 확인하지 못했습니다. 첨부 순서를 확인하고 다시 분석해주세요.','Could not match the procedure photos and diagrams. Check the attachment order and request a new plan.'],
   INVALID_STORY_PLAN:['장별 구성안을 확인하지 못했습니다. 다시 시도해주세요.','Could not validate the carousel plan. Please retry.'],
   BATCH_UNAVAILABLE:['서버가 아직 일괄 생성을 지원하지 않습니다.','The server does not yet support batch generation.'],
   AUTH_REQUIRED:['이미지를 생성하려면 로그인해주세요.','Sign in to generate images.'],
   PROPORTION_MISMATCH:['입력 규격과 사진 비례를 확인해주세요.','Check the dimensions and photograph proportions.']
  };
  setError(t(...(message[code]??['접수 상태를 확인하지 못했습니다. 같은 입력으로 다시 확인해주세요.','Could not confirm submission. Retry with the same details.'] as [string,string])));
 }
 async function confirm(){
  if(!confirmation||submitting.current||confirmation.token!==betaSession()?.token||confirmation.price.creditsAfter<0)return;
  if(confirmation.project.storyCarousel&&!confirmedCarousel(confirmation.project,confirmation.price.count))return;
  submitting.current=true;setSubmittingBusy(true);setError('');setSubmissionSlow(false);
  const slowNotice=window.setTimeout(()=>setSubmissionSlow(true),12_000);
  try{await onReady(confirmation.project,confirmation.price);}catch(e){showError(e);}
  finally{window.clearTimeout(slowNotice);setSubmissionSlow(false);setConfirmation(undefined);submitting.current=false;setSubmittingBusy(false);}
 }
 const companyFields:[FooterField,string,string][]=[['company',t('회사명','Company'),'셀업랩스'],['contact',t('연락처','Phone'),'010-0000-0000'],['email',t('이메일 주소','Email'),'hello@brand.com'],['website',t('홈페이지','Website'),'https://www.brand.com']];
 return <div className="create-page consumer-create">
  <div className="create-heading"><div className="ad-creation-title"><h1>{t('캐러셀 이미지 만들기','Create carousel images')}</h1>{onNew&&<button type="button" className="fresh-ad-button" disabled={busy} onClick={onNew}>{t('새 광고','New ad')}</button>}</div><p>{t('사진과 설명에 맞춰 AI가 장수를 정합니다.','AI chooses the card count from your photos and description.')}</p></div>
  <form aria-busy={busy} onSubmit={e=>{e.preventDefault();void submit();}}>
   <fieldset disabled={submittingBusy} style={{border:0,padding:0,margin:0,minWidth:0}}>
   <section className="creation-section" data-order="1"><h2><span>1</span>{t('광고할 분야','Your industry')}</h2>
    {!chosen&&!kind&&<p className="help">{t('상품은 사진과 기본 정보만으로 시작할 수 있어요.','For products, a photo, name and short description are enough.')}</p>}
    <AdFieldPicker id={id+'-industry'} kind={kind} onKind={setKind} project={project} chosen={chosen} onChosen={setChosen} change={change}/>
    
    <RegulatoryNotice category={project.productProfile.category} material={noticeContext} confirmed={regulatoryOk} onConfirm={confirmRegulatory}/>
   </section>
   <section className="creation-section" data-order="2"><details className="optional-block"><summary><span className="section-title"><b>2</b>{t('회사 정보','Company details')}</span><small>{t('선택','Optional')}</small></summary><p className="help">{t('입력한 정보만 광고에 표시합니다.','Only the details you enter will appear on the ad.')}</p><div className="company-fields">{companyFields.map(([field,label,placeholder])=><div className="field company-field" key={field}><label htmlFor={id+'-'+field}>{label}</label><input id={id+'-'+field} type={field==='email'?'email':field==='contact'?'tel':'text'} maxLength={field==='company'?80:field==='website'?200:100} placeholder={placeholder} value={copy[field]??''} onChange={e=>setCopy(field,e.target.value)}/><label className="company-visible"><input type="checkbox" aria-label={label+t(' 광고에 표시',' shown on ad')} disabled={!copy[field]?.trim()} checked={!!copy[field]?.trim()&&(project.footer?.[field]??true)} onChange={e=>change(p=>({...p,footer:{company:p.footer?.company??true,contact:p.footer?.contact??true,email:p.footer?.email??true,website:p.footer?.website??true,[field]:e.target.checked}}))}/>{t('광고에 표시','Show on ad')}</label></div>)}</div></details></section>
   <section className="creation-section" data-order="3" id={id+'-photos'} tabIndex={-1}><h2><span>3</span>{t('사진 첨부','Add photos')}{service&&<small>{t('선택','Optional')}</small>}</h2><div><PhotoUsage project={project} change={change}/><p className="help">{t('한 번에 여러 장 선택 가능','Select several photos at once')}</p><ReferencePhotos project={project} change={change} onBusyChange={photoBusyChanged} onIssueChange={setPhotoImportIssue}/></div></section>
   {<section className="creation-section" data-order="4"><h2><span>4</span>{t('상품 규격','Product dimensions')}<small>{t('선택','Optional')}</small></h2>
    {service?<p className="help">{t('서비스 광고는 규격 없이 만듭니다.','Service ads do not need product dimensions.')}</p>:<><div className="simple-choice" role="group" aria-label={t('규격 입력 여부','Use dimensions')}>{[false,true].map(on=><button type="button" key={String(on)} aria-pressed={!!axes.length===on} onClick={()=>setDimensionUse(on)}>{on?t('규격 넣기','Add dimensions'):t('규격 없이','No dimensions')}</button>)}</div>{!!axes.length&&<div className="dimension-form"><label className="field">{t('상품 형태','Product shape')}<select aria-label={t('규격 형식','Dimension type')} value={project.productProfile.specType} onChange={e=>change(p=>({...p,productProfile:{...p.productProfile,specType:e.target.value as SpecType},generation:{...p.generation,planarSourceHash:undefined,dimensionBasis:'outer-body'}}))}><option value="rectangular">{t('가로 · 세로 · 높이','Width · Depth · Height')}</option><option value="flat">{t('가로 · 세로','Width · Depth')}</option><option value="cylindrical">{t('지름 · 높이','Diameter · Height')}</option></select></label><DimensionInputs project={project} change={change}/>{aiDimensionChoice&&<DimensionDisplayChoice project={project} change={change} />}{!project.dimensionControl&&<label className="check-field"><input type="checkbox" checked={dimensionsVisible}  onChange={e=>setDimensionVisibility(e.target.checked)}/>{t('광고에 규격 표시','Show dimensions on ad')}</label>}<p className="help">{t('입력한 규격과 단위로 광고를 만듭니다.','The ad uses the entered dimensions and unit.')}</p></div>}</>}
   </section>}
   <section className="creation-section" data-order="5">
    <h2><span>5</span>{t('상품·서비스 상세설명','Product or service details')}</h2>
    <label className="field">{service?t('서비스명','Service name'):t('상품명','Product name')}
     <input id={id+'-name'} maxLength={100} value={project.productName} placeholder={examples.name}
       onChange={e=>change(p=>({...p,productName:e.target.value}))}/>
    </label>
     <CarouselTextInput field="description" id={id+'-description'} label={t('상세설명','Description')}
       rows={project.productProfile.material?4:examples.description.split('\n').length} value={carouselText(project,'description')}
       placeholder={examples.description} onChange={value=>change(p=>withCarouselText(p,'description',value))}/>
     <div className="field"><strong>{t('캐러셀 프롬프트','Carousel prompt')}</strong>
      <div className="simple-choice" role="group" aria-label={t('프롬프트 작성 방식','Prompt authoring')}>
       <button type="button" aria-pressed={settings.carouselPrompt===undefined} onClick={()=>{if(settings.carouselPrompt!==undefined){inactivePrompt.current=settings.carouselPrompt;change(p=>withCreative(p,{carouselPrompt:undefined}));}}}>{t('AI 자동 작성','AI automatic')}</button>
       <button type="button" aria-pressed={settings.carouselPrompt!==undefined} onClick={()=>{if(settings.carouselPrompt===undefined)change(p=>withCreative(p,{carouselPrompt:inactivePrompt.current}));}}>{t('프롬프트 직접 입력','Use my prompt')}</button>
      </div>
     </div>
     {settings.carouselPrompt===undefined?<p className="help">{t('사진과 설명으로 장별 문구와 장면을 작성합니다. 생성 전에 수정할 수 있어요.','Review and edit the copy and scene for each card before generating.')}</p>:
      <label className="field">{t('내 프롬프트','My prompt')}<textarea id={id+'-prompt'} aria-label={t('내 프롬프트','My prompt')} rows={6} maxLength={carouselPromptLimit} required value={settings.carouselPrompt}
       placeholder={t('기획안을 붙여넣거나 원하는 장면을 적어주세요.','Paste your outline or describe the scenes you want.')} onChange={e=>change(p=>withCreative(p,{carouselPrompt:e.target.value}))}/></label>}
     <CarouselTextInput field="request" label={t('추가 요청','Additional requests')} rows={2} value={carouselText(project,'request')}
       placeholder={examples.carouselRequest} onChange={value=>change(p=>withCarouselText(p,'request',value))}/>
    {<InputExampleGuide kind="facts" service={service}/>} 
   </section>
   {<section className="creation-section" data-order="6"><h2><span>6</span>{t('광고 문구','Advertising copy')}</h2><div className="simple-choice" role="group" aria-label={t('광고 문구 작성 방식','Copy mode')}>{(['ai','manual'] as const).map(mode=><button type="button" key={mode} aria-pressed={settings.copyMode===mode} onClick={()=>change(p=>withCreative(p,{copyMode:mode}))}>{mode==='ai'?(project.dimensionControl?t('문구 초안 사용','Use draft copy'):t('AI가 만들기','Let AI write it')):t('직접 입력','Write my own')}</button>)}</div>{settings.copyMode==='ai'?<p className="help">{project.dimensionControl?t('입력 내용의 문구 초안을 검증용 화면에 사용합니다. AI 문구 생성은 실행하지 않습니다.','Use a draft from your inputs for the proof. AI copy generation is not executed.'):t('상세설명을 바탕으로 AI가 광고 제목과 문구를 함께 만듭니다.','AI writes the headline and supporting copy from your description.')}</p>:<><label className="field">{t('광고 제목','Ad headline')}<textarea id={id+'-headline'} rows={2} maxLength={400} value={copy.title} onChange={e=>setCopy('title',e.target.value)}/></label><InputExampleGuide kind="headline" service={service}/><label className="field">{t('광고 설명','Ad supporting copy')}<textarea rows={3} maxLength={400} value={copy.description} onChange={e=>setCopy('description',e.target.value)}/></label><InputExampleGuide kind="copy" service={service}/></>}</section>
   }
   {<section className="creation-section" data-order="7"><h2><span>7</span>{t('광고 목적','Ad purpose')}<small>{t('선택','Optional')}</small></h2><label className="field">{t('목적 선택','Choose a purpose')}<select value={settings.directionId} onChange={e=>change(p=>withCreative(p,{directionId:e.target.value as 'brand'|'offer'|'trust'}))}><option value="brand">{t('AI가 정하기','Let AI decide')}</option><option value="offer">{t('상품·서비스 홍보','Promote the offer')}</option><option value="trust">{t('브랜드·신뢰 강조','Build brand trust')}</option></select></label></section>
   }
   <section className="creation-section" data-order="8"><h2><span>8</span>{t('광고 이미지 비율','Image ratio')}<small>{t('선택','Optional')}</small></h2><label className="field">{t('출력 비율','Output ratio')}<select aria-label={t('출력 비율','Output ratio')} value={project.format} onChange={e=>change(p=>({...p,format:e.target.value as Project['format']}))}>{carouselFormats.map(format=><option key={format} value={format}>{format} · {carouselPlacementLabels[format][language==='ko'?0:1]}</option>)}</select></label><label className="field">{t('광고 문구 언어','Ad copy language')}<select value={project.locale} onChange={e=>change(p=>({...p,locale:e.target.value as 'ko'|'en'}))}><option value="ko">한국어</option><option value="en">English</option></select></label></section>
   </fieldset>
   {error&&<p className={'wizard-error'+(photoImportIssue&&error===photoImportIssue?' photo-upload-error':'')} role="alert">{error}</p>}
   {!regulatoryOk&&<p className="help">{t('1번 광고할 분야의 법규 안내를 확인하면 광고를 만들 수 있습니다.','Confirm the industry notice in step 1 to generate the ad.')}</p>}
   <div className="wizard-actions"><button className="primary-action" type="submit" disabled={busy||!regulatoryOk}><Sparkles size={18}/>{photosBusy?t('사진 불러오는 중…','Loading photos…'):checkingServer?t('서버 준비 확인 중…','Checking server…'):submittingBusy?t('준비 중…','Preparing…'):receipt?.mayRestart?t('새 구성 분석 요청','Request a new analysis'):receipt?t('기존 요청 확인','Check existing request'):t('캐러셀 구성 만들기','Plan carousel')}</button>
   </div>
  </form>
  {confirmation&&confirmation.token===betaSession()?.token&&<BatchConfirmation price={confirmation.price} format={confirmation.project.format} carousel={!!confirmation.project.storyCarousel} busy={busy} pending={submissionSlow&&submittingBusy} onConfirm={()=>void confirm()} onClose={()=>setConfirmation(undefined)} canConfirm={!confirmation.project.storyCarousel||confirmedCarousel(confirmation.project,confirmation.price.count)}>
   {confirmation.project.storyPlan&&<CarouselEditor project={confirmation.project} plan={confirmation.project.storyPlan} busy={busy} onChange={storyPlan=>{setProject(p=>({...p,storyPlan}));setConfirmation(current=>current?{...current,project:{...current.project,storyPlan}}:current);}}/>}
  </BatchConfirmation>}
 </div>;
}
