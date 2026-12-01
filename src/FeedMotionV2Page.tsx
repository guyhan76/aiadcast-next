import {useEffect,useRef,useState} from 'react';
import {storageNamespace} from './beta-session';
import {useUiLanguage} from './ui-language';
import {exportBatch} from './batch-export';
import {emptyMotionInput,motionV2Seconds,motionInputIssue,type MotionInput,type MotionRecord} from './feed-motion-v2';
import {loadMotionRecord,claimMotion,clearMotion,prepareMotion,executeMotion} from './feed-motion-v2-runtime';
import './feed-motion-v2.css';

const accept='image/jpeg,image/png,image/webp';
function Media({file,movie=false}:{file:File;movie?:boolean}){
 const [url,setUrl]=useState('');
 useEffect(()=>{const value=URL.createObjectURL(file);setUrl(value);return()=>URL.revokeObjectURL(value);},[file]);
 return url?(movie?<video src={url} controls playsInline preload="metadata" aria-label="완성 영상"/>:<img src={url} alt=""/>):null;
}
export function FeedMotionV2Page(){
 const {t}=useUiLanguage(),[owner]=useState(storageNamespace);
 const [input,setInput]=useState<MotionInput>(emptyMotionInput),[record,setRecord]=useState<MotionRecord>(),[loaded,setLoaded]=useState(false);
 const [busy,setBusy]=useState(false),[stage,setStage]=useState(''),[error,setError]=useState(''),[notice,setNotice]=useState('');
 const [approval,setApproval]=useState<{input:MotionInput;credits:number}>(),dialog=useRef<HTMLDialogElement>(null);
 const alive=useRef(true),task=useRef<AbortController|undefined>(undefined);
 useEffect(()=>{
  alive.current=true;
  const stop=()=>{task.current?.abort();alive.current=false;};
  window.addEventListener('aiadcast-session-change',stop);
  loadMotionRecord(owner).then(value=>{if(alive.current&&owner===storageNamespace()){setRecord(value);if(value)setInput(value.input);setLoaded(true);}}).catch(()=>{if(alive.current)setError(t('이전 요청을 확인하지 못했습니다. 새 요청을 보내지 않습니다.','Could not verify the previous request. No new request is sent.'));});
  return()=>{stop();window.removeEventListener('aiadcast-session-change',stop);};
 },[owner]);
 useEffect(()=>{if(approval)dialog.current?.showModal();},[approval]);
 const locked=!!record||busy||!loaded;
 const active=(signal:AbortSignal)=>alive.current&&owner===storageNamespace()&&!signal.aborted;
 function message(value:unknown){
  const code=value instanceof Error?value.message:'';
  const messages:Record<string,[string,string]>={
   MOTION_TITLE:['제목을 60자 이내로 입력해주세요.','Enter a title up to 60 characters.'],
   MOTION_COPY:['광고 문구는 100자, 최대 세 줄입니다.','Ad copy: up to 100 characters and three lines.'],
   MOTION_DIRECTION:['움직임 요청은 400자 이내입니다.','Motion direction: up to 400 characters.'],
   MOTION_PHOTOS:['사진 1~3장, 전체 10MB 이하로 첨부해주세요.','Attach one to three photos, up to 10MB total.'],
   MOTION_LOGO:['로고는 5MB 이하 사진으로 첨부해주세요.','Attach an image logo up to 5MB.'],
   MOTION_UNAVAILABLE:['현재 AI 영상 제작을 사용할 수 없습니다.','AI motion generation is unavailable.'],
   MOTION_CREDITS:['크레딧이 부족합니다.','Insufficient credits.'],
   MOTION_QUOTE:['제작 비용을 확인하지 못했습니다.','Could not confirm the creation cost.'],
   MOTION_PRICE_CHANGED:['크레딧이 변경되었습니다. 다시 확인해주세요.','The credit quote changed. Review it again.'],
   MOTION_RENDER:['MP4 합성 서버를 사용할 수 없습니다.','MP4 rendering is unavailable.'],
   MOTION_ACTIVE:['기존 요청이 보관되어 있습니다. 화면을 다시 열어 확인해주세요.','An existing request is stored. Reopen this screen.'],
   SHORTFORM_TEXT_OVERFLOW:['문구가 화면에 들어가지 않습니다. 길이를 줄여주세요.','Shorten the copy to fit the page.'],
   MOTION_DURATION:['AI 영상 길이를 확인하지 못했습니다. 원본 요청은 보관됩니다.','The original motion duration could not be verified. Its request is preserved.'],
   MOTION_OUTPUT:['완성 영상 규격을 확인하지 못했습니다. 원본 영상으로 다시 합성할 수 있습니다.','The output could not be verified. Retry composition with the saved clip.'],
  };
  return messages[code]?t(...messages[code]):t('제작을 완료하지 못했습니다. 접수된 요청은 새로 보내지 않습니다.','Could not finish. Submitted requests are not sent again automatically.');
 }
 function patch(value:Partial<MotionInput>){if(!locked&&!task.current){setInput(i=>({...i,...value}));setError('');}}
 async function work(label:string,fn:(signal:AbortSignal)=>Promise<void>){
  if(task.current||!loaded||!alive.current||owner!==storageNamespace())return;
  const controller=new AbortController();task.current=controller;setBusy(true);setStage(label);setError('');setNotice('');
  try{await fn(controller.signal);}catch(e){if(active(controller.signal))setError(message(e));}
  finally{if(task.current===controller){task.current=undefined;if(alive.current){setBusy(false);setStage('');}}}
 }
 async function prepare(){
  const snapshot=structuredClone(input);
  await work(t('제작 조건 확인 중','Checking creation requirements'),async signal=>{
   const issue=motionInputIssue(snapshot);if(issue)throw Error(issue);
   const credits=await prepareMotion(snapshot,owner,signal);
   if(active(signal))setApproval({input:snapshot,credits});
  });
 }
 async function resume(value:MotionRecord,recover:boolean,signal:AbortSignal){
  await executeMotion(value,recover,signal,next=>{if(active(signal))setRecord(next);},s=>{if(active(signal))setStage(s==='video'?t('AI 영상 제작·조회 중','Creating or checking AI motion'):t('문구·로고·영상 합성 중','Composing copy, logo and motion'));});
  if(active(signal))setNotice(t('원페이지 모션 광고가 완성되었습니다.','Your one-page motion ad is ready.'));
 }
 async function confirm(){
  const approved=approval;if(!approved||task.current)return;setApproval(undefined);
  await work(t('최종 비용 확인 중','Checking final cost'),async signal=>{
   const credits=await prepareMotion(approved.input,owner,signal);
   if(credits!==approved.credits)throw Error('MOTION_PRICE_CHANGED');
   signal.throwIfAborted();
   const value=await claimMotion(owner,approved.input,credits);
   if(!active(signal))return;
   setRecord(value);setInput(value.input);await resume(value,false,signal);
  });
 }
 async function recover(){
  if(!record)return;
  await work(t('기존 요청 확인 중','Checking existing request'),async signal=>{
   const value=await loadMotionRecord(owner);signal.throwIfAborted();
   if(!value||value.id!==record.id)throw Error('MOTION_ACTIVE');
   setRecord(value);await resume(value,true,signal);
  });
 }
 async function reset(){
  if(!record)return;
  const expectedId=record.id;
  await work(t('새 광고 준비 중','Starting a new ad'),async signal=>{
   const latest=await clearMotion(owner,expectedId);
   if(!active(signal))return;
   setRecord(latest);
   setInput(latest?.input??emptyMotionInput());
   if(latest)setNotice(t('다른 탭에서 작업한 최신 광고를 열었습니다.','Opened the latest ad from your other tab.'));
  });
 }
 async function deliver(mode:'save'|'share'){
  if(record?.phase!=='ready'||!record.result)return;
  const file=record.result;
  await work(t('영상 저장·공유 중','Saving or sharing'),async signal=>{
   await exportBatch([file],mode,signal);
   if(active(signal))setNotice(mode==='save'?t('영상 저장을 요청했습니다.','Video save requested.'):t('공유할 앱을 확인해주세요.','Choose an app to share.'));
  });
 }
 return <section className="motion-v2" aria-label={t('원페이지 모션 독립 개발판','Independent one-page motion preview')}>
  <header><h1>{t('원페이지 모션 광고 만들기','Create a one-page motion ad')}</h1><p>{t('4:5 피드 · '+motionV2Seconds+'초 움직임 · 독립 개발판','4:5 feed · '+motionV2Seconds+'s motion · development preview')}</p></header>
  <fieldset disabled={locked}>
   <legend>{t('광고 정보','Ad information')}</legend>
   <div className="motion-v2-kind" role="group" aria-label={t('광고 유형','Ad type')}>
    <button type="button" aria-pressed={input.kind==='product'} onClick={()=>patch({kind:'product'})}>{t('상품','Product')}</button><button type="button" aria-pressed={input.kind==='service'} onClick={()=>patch({kind:'service'})}>{t('서비스','Service')}</button>
   </div>
   <label>{t('제목','Title')}<input value={input.title} maxLength={60} onChange={e=>patch({title:e.target.value})}/></label>
   <label>{t('광고 문구','Ad copy')}<textarea rows={3} maxLength={100} value={input.caption} onChange={e=>patch({caption:e.target.value})} placeholder={t('가격·강조 문구를 정확하게 입력','Enter the exact price and key copy')}/></label>
   <label>{t('움직임 요청 (선택)','Motion direction (optional)')}<textarea rows={3} maxLength={400} value={input.direction} onChange={e=>patch({direction:e.target.value})} placeholder={t('예: 촉촉한 물방울과 자연스러운 빛의 움직임','Example: subtle water droplets and natural moving light')}/></label>
   <label>{t('참조 사진 (최대 3장)','Reference photos (up to 3)')}<input type="file" multiple accept={accept} onChange={e=>{const files=Array.from(e.target.files??[]);e.target.value='';if(files.length>3){setError(message(Error('MOTION_PHOTOS')));return;}patch({photos:files});}}/></label>
   {!!input.photos.length&&<div className="motion-v2-photos">{input.photos.map((file,i)=><div key={i}><Media file={file}/><button type="button" aria-label={t('사진 '+(i+1)+' 삭제','Remove photo '+(i+1))} onClick={()=>patch({photos:input.photos.filter((_,n)=>n!==i)})}>{t('삭제','Remove')}</button></div>)}</div>}
   <label>{t('회사 로고 (선택)','Company logo (optional)')}<input type="file" accept={accept} onChange={e=>patch({logo:e.target.files?.[0]})}/></label>
   {input.logo&&<div className="motion-v2-logo"><Media file={input.logo}/><button type="button" onClick={()=>patch({logo:undefined})}>{t('로고 삭제','Remove logo')}</button></div>}
  </fieldset>
  {error&&<p role="alert">{error}</p>}
  {notice&&<p role="status">{notice}</p>}
  {busy&&<div role="status">{stage}<button type="button" onClick={()=>task.current?.abort()}>{t('조회 중단','Stop checking')}</button></div>}
  {!record&&!busy&&<button className="motion-v2-primary" type="button" disabled={!loaded} onClick={()=>void prepare()}>{t('AI 광고 만들기','Create AI ad')}</button>}
  {record&&(record.phase==='submitted'||record.phase==='motion-ready')&&<><p>{t('기존 요청이 보관되어 있습니다. 추가 생성 없이 이어서 진행합니다.','The previous request is stored. Continue without a new generation.')}</p><button type="button" disabled={busy} className="motion-v2-primary" onClick={()=>void recover()}>{record.phase==='submitted'?t('기존 결과 확인','Check existing result'):t('영상 다시 합성','Retry composition')}</button></>}
  {record?.phase==='ready'&&record.result&&<section><h2>{t('완성 영상','Finished video')}</h2><Media file={record.result} movie/><div className="motion-v2-kind"><button type="button" disabled={busy} onClick={()=>void deliver('save')}>{t('저장','Save')}</button><button type="button" disabled={busy} onClick={()=>void deliver('share')}>{t('공유','Share')}</button></div></section>}
  {record?.phase==='failed'&&<p>{t('기존 요청이 실패로 확인되었습니다.','The prior request is confirmed failed.')}</p>}
  {record&&(record.phase==='ready'||record.phase==='failed')&&<button type="button" disabled={busy} onClick={()=>void reset()}>{t('새로 만들기','Start new')}</button>}
  {approval&&<dialog ref={dialog} aria-label={t('제작 전 확인','Confirm creation')} onCancel={()=>setApproval(undefined)}>
   <h2>{t('제작 전 확인','Confirm creation')}</h2><p>{approval.input.title}</p><p style={{whiteSpace:'pre-line'}}>{approval.input.caption}</p><p>{approval.credits}{t('크레딧',' credits')} · {motionV2Seconds}{t('초','s')}</p><p>{t('제목·가격·로고는 앱에서 고정 합성합니다.','Title, price and logo are composed by the app.')}</p><p><a href="/video-privacy.html" target="_blank" rel="noreferrer">{t('영상 자료 처리 안내','Video data policy')}</a></p><div className="motion-v2-kind"><button type="button" onClick={()=>setApproval(undefined)}>{t('취소','Cancel')}</button><button className="motion-v2-primary" type="button" onClick={()=>void confirm()}>{t('제작 시작','Start creation')}</button></div>
  </dialog>}
 </section>;
}
