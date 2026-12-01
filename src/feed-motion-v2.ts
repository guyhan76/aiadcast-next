import {imageRecipes} from './image-skills.ts';
import {feedMotionSeconds} from './video-duration.ts';

export const motionV2Seconds=feedMotionSeconds;
export const motionV2Size={width:720,height:900,ratio:'4:5'} as const;
export const motionV2Mime=['image/jpeg','image/png','image/webp'] as const;
export type MotionInput={kind:'product'|'service';title:string;caption:string;direction:string;photos:File[];logo?:File};
export type MotionRecord={version:2;id:string;owner:string;credits:number;input:MotionInput;phase:'submitted'|'motion-ready'|'ready'|'failed';motion?:File;result?:File};
export type MotionAccess={feedMotionVideo?:{available:boolean;credits?:number};wallet?:{unlimited?:boolean;credits?:{available:number}}};
export type MotionShots=[string,string,string];
export const emptyMotionInput=():MotionInput=>({kind:'product',title:'',caption:'',direction:'',photos:[]});

export function motionInputIssue(input:MotionInput):string|undefined{
 if(!['product','service'].includes(input.kind))return 'MOTION_INPUT';
 if(typeof input.title!=='string'||!input.title.trim()||input.title.length>60)return 'MOTION_TITLE';
 if(typeof input.caption!=='string'||input.caption.length>100||input.caption.split(/\n/).length>3)return 'MOTION_COPY';
 if(typeof input.direction!=='string'||input.direction.length>400)return 'MOTION_DIRECTION';
 if(!Array.isArray(input.photos)||input.photos.length<1||input.photos.length>3)return 'MOTION_PHOTOS';
 const valid=(file:unknown,limit:number):file is File=>file instanceof File&&file.size>0&&file.size<=limit&&motionV2Mime.some(type=>type===file.type);
 if(input.photos.some(f=>!valid(f,10*1024*1024))||input.photos.reduce((sum,f)=>sum+f.size,0)>10*1024*1024)return 'MOTION_PHOTOS';
 if(input.logo&&!valid(input.logo,5*1024*1024))return 'MOTION_LOGO';
}
export function motionV2Quote(status:MotionAccess):number{
 if(status.feedMotionVideo?.available!==true)throw Error('MOTION_UNAVAILABLE');
 if(status.wallet?.unlimited===true)return 0;
 const amount=status.feedMotionVideo.credits,available=status.wallet?.credits?.available;
 if(typeof amount!=='number'||!Number.isSafeInteger(amount)||amount<=0||typeof available!=='number'||!Number.isSafeInteger(available)||available<0)throw Error('MOTION_QUOTE');
 if(available<amount)throw Error('MOTION_CREDITS');
 return amount;
}
export function motionDirections(input:MotionInput):{shots:MotionShots;skills:string[]}{
 const issue=motionInputIssue(input);if(issue)throw Error(issue);
 const words=[input.title,input.caption,input.direction].join(' ');
 const noWater=/물(?:방울|보라)?\s*(?:없이|금지|제외|넣지)|(?:no|without)\s+(?:water|droplets|splashes)/i.test(words);
 const hydration=input.kind==='product'&&!noWater&&/수분|보습|촉촉|세럼|hydration|moistur|serum/i.test(words);
 const proposed=input.kind==='service'?['contextual-use','natural-window-light','closeup']:hydration?['studio-product','water-droplets','macro']:['studio-product','macro','showcase'];
 const selected=proposed.flatMap(id=>imageRecipes.find(recipe=>recipe.id===id)??[]);
 const guard='Keep exact reference identity, proportions, materials and printed product label. No invented facts, people, captions, prices, logos, narration or music. One continuous scene; no still-photo zoom.';
 const beats=input.kind==='service'?[
  'Open on the recognizable reference setting with authentic visible movement.',
  'Reveal a genuine detail of the service setting or supported process.',
  'Resolve in a stable, recognizable view without invented outcomes.'
 ]:[
  'Open immediately on the exact reference product with a compelling real physical motion or moving light.',
  'Show a detail through believable movement; preserve shape and label.',
  'Resolve with the same intact product clearly visible in a coherent final view.'
 ];
 const shots=beats.map((beat,i)=>{
  const request=i===0&&input.direction.trim()?' Customer motion direction: '+input.direction.trim():'';
  const recipe=selected[i]?.instruction??'';
  const required=beat+request+' '+guard;
  // Never truncate the customer's motion direction or the preservation rule.
  return recipe&&required.length+recipe.length+1<=900?required+' '+recipe:required;
 }) as MotionShots;
 return {shots,skills:selected.map(s=>s.id)};
}
export function validMotionRecord(record:unknown,owner:string):record is MotionRecord{
 if(!record||typeof record!=='object')return false;
 const r=record as MotionRecord;
 if(r.version!==2||r.owner!==owner||typeof r.id!=='string'||!/^[-a-f0-9]{36}$/.test(r.id)||!Number.isSafeInteger(r.credits)||r.credits<0||!['submitted','motion-ready','ready','failed'].includes(r.phase)||!r.input||motionInputIssue(r.input))return false;
 const video=(file:unknown)=>file instanceof File&&file.type==='video/mp4'&&file.size>0&&file.size<=32*1024*1024;
 return r.phase==='submitted'||r.phase==='failed'?r.motion===undefined&&r.result===undefined:r.phase==='motion-ready'?video(r.motion)&&r.result===undefined:video(r.motion)&&video(r.result);
}
export function assertMotionTransition(previous:MotionRecord,next:MotionRecord,owner:string){
 if(!validMotionRecord(previous,owner)||!validMotionRecord(next,owner)||previous.id!==next.id||previous.credits!==next.credits)throw Error('MOTION_RECORD');
 if(!(previous.phase==='submitted'&&['motion-ready','failed'].includes(next.phase)||previous.phase==='motion-ready'&&next.phase==='ready'))throw Error('MOTION_TRANSITION');
}
