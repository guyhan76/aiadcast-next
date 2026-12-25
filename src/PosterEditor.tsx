import {useEffect,useMemo,useRef,useState,type KeyboardEvent,type PointerEvent} from 'react';
import {Eye,EyeOff,Plus,RotateCcw,Trash2,X} from 'lucide-react';
import {useUiLanguage} from './ui-language';
import {drawPoster,posterSeconds,type PosterLayer,type PosterBlock,type PosterRole} from './motion-poster';
import './motion-ad.css';
import {addButton,addedAt,applyEdits,drawEdited,editedBox,editScale,emptyEdit,gone,hasEdits,removeButton,type PosterEdit,type PosterEdits} from './poster-edits';

const names:Record<PosterRole,[string,string]>={eyebrow:['브랜드','Brand'],headline:['제목','Title'],sub:['설명','Subtitle'],benefit:['내용','Point'],price:['가격','Price'],badge:['스티커','Badge'],cta:['버튼','Button']};
const swatches=['#ffffff','#171717','#e23b2e','#ff6a13','#ffd400','#1f8a4c','#1d63ed','#6b4a34'];
const limits:Record<PosterRole,number>={eyebrow:20,headline:24,sub:32,benefit:40,price:40,badge:12,cta:20};
/** base 가 있으면 그 이미지에서 고친 글자만 바꾸고, 없으면 글자 없는 사진 위에 모든 글자를 올린다. */
export type EditorSource={plate:HTMLImageElement;logo:PosterLayer[];layers:PosterLayer[];base?:HTMLImageElement};

/** 완성 광고의 글자와 버튼을 손가락으로 옮기고 고치는 화면. 사진은 그대로라 크레딧이 들지 않는다. */
export function PosterEditor({still:made,load,texts:printed,edits:saved,named,addable,done,onSave,onClose}:{still:{width:number;height:number;blocks:PosterBlock[]};load:()=>Promise<EditorSource>;texts:string[];edits?:PosterEdits;/** 역할 대신 글자 내용으로 이름을 붙인다. */named?:boolean;/** 버튼 없이 만든 광고에 버튼을 새로 얹을 수 있다. */addable?:boolean;done:boolean;onSave:(edits:PosterEdits)=>void;onClose:()=>void}){
 const {t}=useUiLanguage(),dialog=useRef<HTMLDialogElement>(null),canvas=useRef<HTMLCanvasElement>(null),stage=useRef<HTMLDivElement>(null);
 const [loaded,setLoaded]=useState<EditorSource>(),[styled,setStyled]=useState<PosterLayer[]>([]),[edits,setEdits]=useState<PosterEdits>(()=>structuredClone(saved??{})),[pick,setPick]=useState<number>(),[failed,setFailed]=useState(false),[guide,setGuide]=useState(false);
 // 새로 얹은 버튼은 원래 글자 덩어리 다음 번호를 쓴다.
 const added=addedAt(edits),still=added===undefined?made:{...made,blocks:[...made.blocks,{role:'cta' as const,x:0,y:0,w:0,h:0}]},texts=added===undefined?printed:[...printed,''];
 const drag=useRef<{block:number;x:number;y:number;dx:number;dy:number}|undefined>(undefined);
 const label=(i:number)=>{if(named&&i!==added)return texts[i].length>10?texts[i].slice(0,9)+'…':texts[i];const role=still.blocks[i].role,same=still.blocks.map((b,j)=>b.role===role?j:-1).filter(j=>j>=0);return t(...names[role])+(same.length>1?' '+(same.indexOf(i)+1):'');};
 useEffect(()=>{dialog.current?.showModal();let live=true;void load().then(v=>{if(live)setLoaded(v);}).catch(()=>{if(live)setFailed(true);});return()=>{live=false;};},[]);
 // 글자를 다시 쓰는 일은 내용·색이 바뀔 때만 한다. 옮기고 키우는 일은 그리는 자리만 바꾼다.
 const looks=JSON.stringify(Object.entries(edits).map(([i,e])=>[i,e.text,e.color,e.add]));
 useEffect(()=>{if(!loaded)return;let live=true;void applyEdits(loaded.layers,Object.fromEntries(Object.entries(edits).map(([i,e])=>[i,{text:e.text,color:e.color,add:e.add}])),still.width,still.height).then(v=>{if(live)setStyled(v);}).catch(()=>{if(live)setFailed(true);});return()=>{live=false;};},[loaded,looks]);
 const placed=useMemo(()=>styled.filter(l=>!gone(edits[l.block!])).map(l=>editedBox(l,edits[l.block!])),[styled,edits]);
 useEffect(()=>{
  const c=canvas.current;if(!c||!loaded)return;if(c.width!==still.width){c.width=still.width;c.height=still.height;}
  if(loaded.base)drawEdited(c.getContext('2d')!,loaded.base,loaded.layers,placed,edits);
  else drawPoster(c.getContext('2d')!,loaded.plate,loaded.plate.naturalWidth,loaded.plate.naturalHeight,[...loaded.logo,...placed],posterSeconds);
 },[loaded,placed,edits]);
 const change=(i:number,value:PosterEdit)=>setEdits(all=>({...all,[i]:{...all[i],...value}}));
 const add=()=>{if(!loaded)return;const at=made.blocks.length;setEdits(all=>addButton(all,at,t('상담하기','Contact us'),loaded.plate,[...placed,...loaded.logo],made.width,made.height));setPick(at);};
 const edit=pick===undefined?undefined:edits[pick]??{},chosen=placed.find(l=>l.block===pick);
 const point=(e:PointerEvent)=>{const r=stage.current!.getBoundingClientRect();return {x:(e.clientX-r.left)/r.width,y:(e.clientY-r.top)/r.height,padX:Math.max(0,22/r.width),padY:Math.max(0,22/r.height)};};
 function down(e:PointerEvent){
  if(!loaded)return;const p=point(e),near=(l:PosterLayer)=>Math.hypot(Math.max(l.x-p.x,0,p.x-l.x-l.w),Math.max(l.y-p.y,0,p.y-l.y-l.h)*still.height/still.width);
  const hit=placed.filter(l=>p.x>=l.x-p.padX&&p.x<=l.x+l.w+p.padX&&p.y>=l.y-p.padY&&p.y<=l.y+l.h+p.padY).sort((a,b)=>near(a)-near(b)||a.w*a.h-b.w*b.h)[0];
  setPick(hit?.block);if(!hit)return;
  const at=edits[hit.block!]??{};drag.current={block:hit.block!,x:p.x-(at.dx??0),y:p.y-(at.dy??0),dx:at.dx??0,dy:at.dy??0};e.currentTarget.setPointerCapture(e.pointerId);
 }
 function move(e:PointerEvent){
  const block=drag.current?.block;if(!drag.current||block===undefined)return;const p=point(e),base=styled.find(l=>l.block===block);if(!base)return;
  let dx=p.x-drag.current.x;const dy=p.y-drag.current.y,off=base.x+base.w/2+dx-.5,snap=Math.abs(off)<.012;if(snap)dx-=off;setGuide(snap);change(block,{dx,dy});
 }
 const up=()=>{drag.current=undefined;setGuide(false);};
 function keys(e:KeyboardEvent){
  const by=({ArrowLeft:[-1,0],ArrowRight:[1,0],ArrowUp:[0,-1],ArrowDown:[0,1]} as Record<string,number[]>)[e.key];
  if(!by||pick===undefined)return;e.preventDefault();change(pick,{dx:(edit!.dx??0)+by[0]*.005,dy:(edit!.dy??0)+by[1]*.004});
 }
 const crowd=chosen&&placed.some(l=>l!==chosen&&Math.max(0,Math.min(l.x+l.w,chosen.x+chosen.w)-Math.max(l.x,chosen.x))*Math.max(0,Math.min(l.y+l.h,chosen.y+chosen.h)-Math.max(l.y,chosen.y))>.3*Math.min(l.w*l.h,chosen.w*chosen.h));
 const tip=crowd?t('다른 글자와 겹쳐요. 조금 옮겨 주세요.','This overlaps other text. Move it a little.'):edit?.text!==undefined&&!edit.hide&&!edit.add?t('바꾼 글자는 앱 글꼴로 보여요.','Edited text uses the app font.'):'';
 const changed=JSON.stringify(edits)!==JSON.stringify(saved??{});
 const close=()=>{if(!changed||window.confirm(t('고친 내용을 저장하지 않고 닫을까요?','Close without saving your changes?')))onClose();};
 return <dialog className="pe" ref={dialog} aria-label={t('글자·버튼 고치기','Edit text and buttons')} onCancel={e=>{e.preventDefault();close();}}>
  <header><button type="button" className="pe-icon" aria-label={t('닫기','Close')} onClick={close}><X size={22}/></button><h2>{t('글자·버튼 고치기','Edit text and buttons')}</h2><button type="button" className="pe-save" disabled={!loaded||!changed} onClick={()=>onSave(Object.fromEntries(Object.entries(added!==undefined&&gone(edits[added])?removeButton(edits):edits).filter(([,e])=>!emptyEdit(e))))}>{t('저장','Save')}</button></header>
  <div className="pe-body">
   <div className="pe-view"><div className="pe-stage" ref={stage} style={{aspectRatio:`${still.width}/${still.height}`}} tabIndex={0} role="application" aria-label={t('광고 화면. 글자를 눌러 고르고 끌어서 옮기세요. 방향키로도 옮길 수 있어요.','Ad canvas. Tap text to select it and drag to move, or use the arrow keys.')} onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} onKeyDown={keys}>
    <canvas ref={canvas}/>
    {pick===undefined&&placed.map(l=><i key={l.block} className="pe-hot" style={{left:l.x*100+'%',top:l.y*100+'%',width:l.w*100+'%',height:l.h*100+'%'}}/>)}
    {chosen&&<i className="pe-box" style={{left:chosen.x*100+'%',top:chosen.y*100+'%',width:chosen.w*100+'%',height:chosen.h*100+'%'}}/>}{guide&&<i className="pe-guide"/>}
   </div>{tip&&<p className="pe-tip" role="status">{tip}</p>}</div>
   <div className="pe-panel">
    {failed&&<p role="alert">{t('편집 화면을 열지 못했어요. 닫았다가 다시 열어 주세요.','Could not open the editor. Close it and try again.')}</p>}
    <div className="pe-chips" role="group" aria-label={t('고칠 글자','Choose what to edit')}>{still.blocks.map((_,i)=><button type="button" key={i} aria-pressed={pick===i} data-hidden={edits[i]?.hide||undefined} onClick={()=>setPick(i)}>{label(i)}</button>)}{addable&&loaded&&!still.blocks.some(b=>b.role==='cta')&&<button type="button" className="pe-add" onClick={add}><Plus size={17}/>{t('버튼 추가','Add a button')}</button>}</div>
    {pick===undefined?<p className="pe-hint">{t('바꿀 글자나 버튼을 누르세요. 손가락으로 끌면 옮겨져요.','Tap a text or button to change it. Drag to move it.')}</p>:<>
     <label>{t('바꿀 내용','New text')}<input value={edit!.text??texts[pick]} maxLength={named&&pick!==added?80:limits[still.blocks[pick].role]} disabled={edit!.hide} onChange={e=>change(pick,{text:e.target.value===texts[pick]?undefined:e.target.value})}/></label>
     <label>{t('크기','Size')}<span><input type="range" min={editScale.min*100} max={editScale.max*100} step={2} disabled={edit!.hide} value={Math.round((edit!.scale??1)*100)} onChange={e=>change(pick,{scale:Number(e.target.value)/100})}/><b>{Math.round((edit!.scale??1)*100)}%</b></span></label>
     <div className="pe-colors" role="group" aria-label={['cta','badge'].includes(still.blocks[pick].role)?t('바탕색','Fill color'):t('글자색','Text color')}>{swatches.map(c=><button type="button" key={c} aria-label={c} aria-pressed={edit!.color===c} disabled={edit!.hide} style={{background:c}} onClick={()=>change(pick,{color:c})}/>)}<label className="pe-any"><input type="color" aria-label={t('다른 색','Another color')} disabled={edit!.hide} value={edit!.color??edit!.add?.fill??'#171717'} onChange={e=>change(pick,{color:e.target.value})}/></label></div>
     {pick===added?<button type="button" className="pe-all" onClick={()=>{setPick(undefined);setEdits(removeButton);}}><Trash2 size={18}/>{t('버튼 빼기','Remove button')}</button>:<div className="pe-row"><button type="button" onClick={()=>change(pick,{hide:!edit!.hide})}>{edit!.hide?<Eye size={18}/>:<EyeOff size={18}/>}{edit!.hide?t('다시 보이기','Show'):t('이 글자 숨기기','Hide this')}</button><button type="button" disabled={emptyEdit(edit)} onClick={()=>setEdits(all=>{const next={...all};delete next[pick];return next;})}><RotateCcw size={18}/>{t('이 글자만 처음대로','Reset this')}</button></div>}
    </>}
    {hasEdits(edits)&&pick===undefined&&<button type="button" className="pe-all" onClick={()=>setEdits({})}><RotateCcw size={18}/>{t('모두 처음 디자인으로','Reset everything')}</button>}
    {pick===undefined&&<p className="pe-hint">{done?t('저장하면 영상에 바로 반영해요. 크레딧은 들지 않아요.','Saving updates your video. No credits are used.'):t('크레딧은 들지 않아요.','No credits are used.')}</p>}
   </div>
  </div>
 </dialog>;
}
