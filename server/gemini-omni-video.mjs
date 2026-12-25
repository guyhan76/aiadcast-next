import {omniTurns,omniBudget,omniSceneTiming} from '../src/video-omni.ts';
import {feedMotionSeconds,legacyFeedMotionSeconds} from '../src/video-duration.ts';
import {videoCreditsPerSecond} from '../src/pricing.ts';
import {movingCamera, readPosterFilm} from '../src/motion-directions.ts';
import {validVideoShots} from '../src/video-prompt.ts';
import {checkFilm} from './film-check.mjs';

const endpoint='https://generativelanguage.googleapis.com/v1beta/interactions';
const model='gemini-omni-1.2-flash';
const maxResponseBytes=64*1024*1024;

async function interaction(key,path,body){
  const response=await fetch(endpoint+path,{
    method:body?'POST':'GET',redirect:'error',signal:AbortSignal.timeout(55000),
    headers:{'x-goog-api-key':key,'Content-Type':'application/json'},
    ...(body?{body:JSON.stringify(body)}:{})
  });
  if(!response.ok){
    await response.body?.cancel();
    throw Object.assign(Error('GEMINI_HTTP_ERROR'),{providerStatus:response.status});
  }
  const chunks=[];let size=0;
  for await(const chunk of response.body){
    size+=chunk.length;
    if(size>maxResponseBytes)throw Error('GEMINI_RESPONSE_TOO_LARGE');
    chunks.push(chunk);
  }
  return JSON.parse(Buffer.concat(chunks).toString('utf8'));
}

// Keep each approved voice-over sentence intact and speak it once.
function voiceByTurn(narration,stops,seconds){
  const lines=narration.split(/(?<=[.!?。！？])\s+|\r?\n+/u).map(line=>line.trim()).filter(Boolean);
  const result=stops.map(() => []);
  const length=lines.reduce((n,line)=>n+line.length,0);
  let consumed=0;
  for(const line of lines){
    const time=seconds*consumed/length;
    const i=stops.findIndex(end=>time<end);
    result[i].push(line);consumed+=line.length;
  }
  return result.map(group=>group.join(' '));
}

export function geminiScriptPlan(plan,body){
  const {groups,stops}=omniSceneTiming(plan.duration);
  const ends=groups.map(group=>stops[group[group.length-1]+1]);
  const narration=voiceByTurn(body.voice?body.narration:'',ends,plan.duration);
  const scripts=groups.map((group,turn)=>{
    const first=group[0],last=group[group.length-1];
    return [
      'Film only part '+(turn+1)+' of '+groups.length+' of the same '+plan.duration+'s ad, covering '+stops[first]+'–'+stops[last+1]+'s. Use the approved scene directions below.',
      'Subject: '+body.brief.title+'. Style: '+(body.brief.style??body.brief.kind)+'. Preserve reference appearance, people, voices, props and location. Keep app UI and added lettering out of frame.',
      ...(body.appearanceReference===true && !first?['Use photos for appearance only. Film the scripted starting quantity, placement and people. Track the same objects through the shot.']:[]),
      first?'Start from this exact previous end frame: '+body.sceneCues[first-1].endFrame:'Begin immediately on the approved opening action.',
      ...group.map(i=>[
        'Ad time '+stops[i]+'–'+stops[i+1]+'s: '+body.shots[i],
        'On-camera speech: '+(body.sceneCues[i].dialogue.trim()||'none')+'. Match the named speaker and visible action.',
        'Location sound: '+body.sceneCues[i].sound,
        'End frame: '+body.sceneCues[i].endFrame
      ].join('\n')),
      body.music?'Instrumental bed: '+body.musicStyle:'No background music.',
      narration[turn]?'Off-camera voice: '+narration[turn]+'. '+body.voiceStyle:'No off-camera voice.',
      turn===groups.length-1?'Finish on the approved closing action.':'End on the specified frame, ready for the next part.'
    ].join('\n');
  });
  return {...plan,turnScripts:scripts};
}

export const geminiOmni={
  model,revision:'gemini/'+model+'/pilot-v1',singleSubmit:true,
  key:()=>process.env.GEMINI_API_KEY?.trim(),
  accepts:body=>omniTurns(body.seconds).length>0 && ['9:16','16:9'].includes(body.ratio) &&
    ['manual','auto'].includes(body.promptMode) && ['service','product'].includes(body.brief?.kind) &&
    Array.isArray(body.references) && body.references.length<=6 && (body.brief.kind==='service'||body.references.length>0),
  upload:async()=>[],
  estimate:async(_key,input)=>omniBudget(input.localExtension?.total??parseInt(input.response_format.duration,10)).holdMicros,
  input(plan){
    const [direction,...references]=plan.content;
    const turns=omniTurns(plan.duration);
    if(!turns.length)throw Error('INVALID_VIDEO_DURATION');
    const images=references.map(reference=>{
      const uri=reference.image_url.url;
      return {type:'image',mime_type:uri.slice(5,uri.indexOf(';')),data:uri.slice(uri.indexOf(',')+1)};
    });
    const text=plan.turnScripts?.[0]??(turns.length===1?direction.text:direction.text+'\nProduction timing: this is a '+plan.duration+'-second plan. Generate only 0–'+turns[0]+'s now; reserve subsequent actions and dialogue for the continuation.');
    return {model,background:true,store:true,input:[...images,{type:'text',text}],
      response_format:{type:'video',aspect_ratio:plan.ratio,resolution:'720p',duration:turns[0]+'s'},
      ...(turns.length>1?{localExtension:{total:plan.duration,ratio:plan.ratio,...(plan.turnScripts?{remaining:plan.turnScripts.slice(1)}:{})}}:{})};
  },
  async submit(key,{localExtension,...input}){
    const id=await submitInteraction(key,input);
    return localExtension?JSON.stringify({...localExtension,id,turn:0,cost:0}):id;
  },
  async poll(key,saved,download=false,replace){
    if(!saved.startsWith('{'))return readVideo(key,saved,download);
    const state=JSON.parse(saved);
    if(state.claimed)return {state:Date.now()-state.claimed<65000?'running':'uncertain'};
    if(state.failed)return {state:'failed',actualMicros:state.cost};
    const turns=omniTurns(state.total);
    const elapsed=turns.slice(0,state.turn+1).reduce((sum,n)=>sum+n,0);
    const final=state.turn===turns.length-1;
    const result=await readVideo(key,state.id,download&&final,elapsed);
    if(result.state==='running')return result;
    const cost=state.cost+(result.actualMicros??(result.state==='ready'?elapsed*100000:0));
    if(result.state==='failed'||final)return {...result,actualMicros:cost,artifactId:'gemini-'+state.id.slice(0,120)};
    // Persist the claim before sending a billable continuation. An ambiguous network result
    // stays claimed across concurrent polls, restarts and retries.
    const claim=JSON.stringify({...state,claimed:Date.now()});
    if(!await replace(saved,claim))return {state:'running'};
    const next=turns[state.turn+1];
    let id;
    try{
      id=await submitInteraction(key,{model,background:true,store:true,previous_interaction_id:state.id,
        input:state.remaining?.length?'Extend the previous video. '+state.remaining[0]:'Extend this video. Continue the approved storyboard from '+elapsed+'s through '+(elapsed+next)+'s. Preserve voices, people, setting and product. Perform only the next actions and dialogue, without repeating earlier actions.'+(elapsed+next===state.total?' Finish the approved closing action.':' Reserve the ending for the next turn.'),
        response_format:{type:'video',resolution:'720p',aspect_ratio:state.ratio,duration:next+'s'}});
    }catch(error){
      if([400,401,402,403,404,422,423,429].includes(error.providerStatus)){
        await replace(claim,JSON.stringify({...state,failed:true,cost}));
        return {state:'failed',actualMicros:cost};
      }
      return {state:'uncertain'};
    }
    await replace(claim,JSON.stringify({...state,id,turn:state.turn+1,cost,...(state.remaining?{remaining:state.remaining.slice(1)}:{})}));
    return {state:'running'};
  }
};

async function submitInteraction(key,input){
  const result=await interaction(key,'',input);
  if(typeof result.id!=='string'||!/^[A-Za-z0-9._~=-]{1,1024}$/.test(result.id))throw Error('GEMINI_MISSING_ID');
  return result.id;
}

// Read the movie header from ISO BMFF boxes. A continuation-only response must
// never be delivered as the full paid ad.
function movieSeconds(file,start=0,end=file.length,insideMoov=false){
  for(let pos=start;pos+8<=end;){
    let size=file.readUInt32BE(pos),header=8;
    if(size===1){if(pos+16>end)return;size=Number(file.readBigUInt64BE(pos+8));header=16;}
    if(size===0)size=end-pos;
    if(size<header||pos+size>end)return;
    const type=file.toString('ascii',pos+4,pos+8),data=pos+header;
    if(type==='moov'&&!insideMoov)return movieSeconds(file,data,pos+size,true);
    if(type==='mvhd'&&insideMoov&&data<pos+size){
      const v=file[data],scaleOffset=data+(v===1?20:12);
      if(v>1||scaleOffset+(v===1?12:8)>pos+size)return;
      const scale=file.readUInt32BE(scaleOffset);
      const duration=v===1?Number(file.readBigUInt64BE(scaleOffset+4)):file.readUInt32BE(scaleOffset+4);
      if(scale)return duration/scale;
    }
    pos+=size;
  }
}

async function readVideo(key,id,download=false,expectedSeconds,keepInput=false){
    const result=await interaction(key,'/'+encodeURIComponent(id));
    if(['in_progress','queued','processing'].includes(result.status))return {state:'running'};
    if(['failed','cancelled','requires_action','incomplete'].includes(result.status))return {state:'failed'};
    if(result.status!=='completed')throw Error('GEMINI_UNKNOWN_STATUS');
    const video=result.steps?.filter(step=>step.type==='model_output').flatMap(step=>step.content??[])
      .find(item=>item.type==='video'&&item.mime_type==='video/mp4'&&typeof item.data==='string');
    if(!video||Buffer.from(video.data.slice(0,16),'base64').toString('ascii',4,8)!=='ftyp')return {state:'failed'};
    const usage=result.usage;
    const actualMicros=Number.isSafeInteger(usage?.total_output_tokens)&&usage.total_output_tokens>0 &&
      Number.isSafeInteger(usage?.total_input_tokens)?Math.ceil(usage.total_output_tokens*12+usage.total_input_tokens*1.5):undefined;
    const file=download||expectedSeconds?Buffer.from(video.data,'base64'):undefined;
    if(expectedSeconds){
      const duration=movieSeconds(file);
      if(!Number.isFinite(duration)||Math.abs(duration-expectedSeconds)>0.6)return {state:'failed',actualMicros};
    }
    return {state:'ready',actualMicros,...(download?{file}:{}),...(keepInput?{input:result.steps.find(step=>step.type==='user_input')?.content}:{})};
}


// The dedicated one-page channel uses a single Gemini interaction, not the
// administrator's comparison pilot or a billable video extension.
const feedIdPrefix='omni-feed:';
export async function geminiFeedConnection(){
  const key=geminiOmni.key();
  if(!key)return {state:'missing_credentials',model};
  try{
    const response=await fetch('https://generativelanguage.googleapis.com/v1beta/models/'+model,{
      method:'GET',redirect:'error',signal:AbortSignal.timeout(10000),headers:{'x-goog-api-key':key}
    });
    if(!response.ok){await response.body?.cancel();return {state:'unverified',model,httpStatus:response.status};}
    const metadata=await response.json();
    return {state:metadata.name==='models/'+model?'model_available':'unverified',model,httpStatus:200};
  }catch{return {state:'unverified',model,httpStatus:null};}
}

export const geminiFeedVideo={
  model,
  // "veo/" is the pre-existing, persisted one-page-only dispatch namespace.
  // The model and revision suffix identify the actual Gemini API provider.
  revision:'veo/'+model+'/feed-motion-v2',
  singleSubmit:true,
  key:geminiOmni.key,
  // 초당 2크레딧(대표 확정)으로 실제 영상 길이만큼만 받는다. 영상 상품이 꺼져 있으면(가격표 없음) 팔지 않는다.
  credits:prices=>prices[legacyFeedMotionSeconds]===undefined?undefined:feedMotionSeconds*videoCreditsPerSecond,
  accepts:body=>body.seconds===feedMotionSeconds&&['16:9','9:16'].includes(body.ratio)&&body.promptMode==='auto'&&
    validVideoShots(body.shots)&&body.manualPrompt===undefined&&body.music===false&&body.voice===false&&
    Array.isArray(body.references)&&body.references.length>=1&&body.references.length<=8,
  upload:async()=>[],
  async estimate(_key,input){
    const connection=await geminiFeedConnection();
    if(connection.state!=='model_available'){
      const code={401:'VIDEO_PROVIDER_AUTH',403:'VIDEO_PROVIDER_PERMISSION',404:'VIDEO_PROVIDER_MODEL',429:'VIDEO_PROVIDER_LIMIT'}[connection.httpStatus]??'VIDEO_QUOTE_UNAVAILABLE';
      throw Object.assign(Error('GEMINI_FEED_PREFLIGHT'),{videoPreflightCode:code});
    }
    // Reserve the established Omni allowance of $0.10 per second including input overhead,
    // twice: a film that fails the check is filmed once more at our cost, plus the two checks.
    return 2*parseInt(input.response_format.duration,10)*100000+60000;
  },
  input(plan){
    if(plan.duration!==feedMotionSeconds||!['16:9','9:16'].includes(plan.ratio))throw Error('INVALID_VIDEO_DURATION');
    const [direction,...references]=plan.content,film=readPosterFilm(direction.text);
    const images=references.slice(0,film?1:3).map(({image_url:{url}})=>{
      const match=/^data:(image\/(?:jpeg|png|webp));base64,(.+)$/.exec(url);
      if(!match)throw Error('INVALID_VIDEO_REFERENCE');
      return {type:'image',mime_type:match[1],data:match[2]};
    });
    if(!images.length)throw Error('INVALID_VIDEO_REFERENCE');
    // 원페이지 모션의 완성 광고는 글자를 걷어 낸 사진 한 장을 첫 장면 그대로 움직인다.
    const text=film?'Animate this exact photograph; it is the first frame. '+(film.includes(movingCamera)?'Keep its place, light and colours for the entire clip; the camera moves as described below.':'Keep its framing, camera position, light and colours for the entire clip.')+' The product keeps its real shape, size and printed label in every frame, with natural material physics and correct hands. No cuts, no new objects, no lettering, captions, logos, graphics, glow or effects are added. Quiet natural location sound only, no music or voice.\n'+film:direction.text+'\nFilm only the moving scene for a single-page ad. Keep important subjects and actions near the center for the final layout. Preserve the supplied subject and its real label in every frame. If a reference is a finished advertisement or page design, use its product and photographic scene only and leave out its lettering, badges, icons and panels. References may have a different shape from the video: rebuild the real set around the subject so the picture is one seamless scene from edge to edge. Never show blurred, flat, mirrored or darker bands, bars, borders or letterboxing at the top, bottom or sides, and no visible seams. The app adds title, caption and logo separately. Do not add on-screen text, a new logo, spoken dialogue, narration or music.';
    return {model,background:true,store:true,input:[...images,{type:'text',text}],
      response_format:{type:'video',aspect_ratio:plan.ratio,resolution:'720p',duration:feedMotionSeconds+'s'}};
  },
  async submit(key,input){
    const id=await submitInteraction(key,input),ratio=input.response_format.aspect_ratio;
    return feedIdPrefix+JSON.stringify({id,ratio});
  },
  // 받은 영상을 검사해 눈에 띄는 결함이 있으면 추가 차감 없이 한 번만 다시 찍는다. 다시 찍어도 결함이 뚜렷하거나 다시 찍지 못하면 실패로 끝내 차감하지 않는다.
  // 글자뿐인 예전 id는 검사 없이 그대로 받는다. 새 주문은 id 하나에 단계를 함께 적는다: 처음(id, ratio) → 검사 중(claimed) → 다시 주문하는 중(claimed, retaking) → 다시 찍는 중(first) → 끝(done 또는 rejected).
  async poll(key,saved,download=false,replace){
    const bad=()=>Error('GEMINI_INVALID_FEED_ID'),valid=id=>typeof id==='string'&&/^[A-Za-z0-9._~=-]{1,1024}$/.test(id);
    if(typeof saved!=='string'||!saved.startsWith(feedIdPrefix))throw bad();
    const text=saved.slice(feedIdPrefix.length);
    const job=text.startsWith('{')?JSON.parse(text):{id:text},pack=next=>feedIdPrefix+JSON.stringify(next);
    if(!valid(job.id)||job.first&&!valid(job.first.id))throw bad();
    if(job.rejected)return {state:'failed',actualMicros:job.cost};
    if(job.claimed){
      if(Date.now()-job.claimed<150000)return {state:'running'};
      // 검사하던 서버가 멈췄으면 이미 받은 영상을 보낸다. 결함을 확인하고 다시 주문하던 중이었으면 실패로 끝내고, 주문이 들어갔을 수 있는 비용까지 적는다.
      const next=pack(job.retaking?{id:job.id,cost:job.cost+feedMotionSeconds*100000,rejected:true}:{id:job.id,cost:job.cost,done:true});
      return await replace(saved,next)?this.poll(key,next,download,replace):{state:'running'};
    }
    if(job.done){
      const ready=await readVideo(key,job.id,download,feedMotionSeconds);
      return ready.state==='running'?ready:{...ready,actualMicros:job.cost,artifactId:'gemini-'+job.id.slice(0,120)};
    }
    const ready=await readVideo(key,job.id,true,feedMotionSeconds,true),{file,input,...plain}=ready;
    if(!replace||!text.startsWith('{')||ready.state==='running')return download?{...plain,...(file?{file}:{})}:plain;
    const spent=(job.cost??0)+(ready.actualMicros??(ready.state==='ready'?feedMotionSeconds*100000:0));
    if(ready.state!=='ready'){
      if(!job.first)return plain;
      // 처음 영상은 결함이 뚜렷했으므로 다시 찍은 영상이 실패하면 보낼 것이 없다.
      const next=pack({id:job.id,cost:spent,rejected:true});
      return await replace(saved,next)?this.poll(key,next,download,replace):{state:'running'};
    }
    const claim=pack({...job,cost:spent,claimed:Date.now()});
    if(!await replace(saved,claim))return {state:'running'};
    const pictures=(Array.isArray(input)?input:[]).filter(p=>p.type==='image'&&typeof p.data==='string'&&p.mime_type==='image/jpeg').map(p=>p.data),plan=(Array.isArray(input)?input:[]).find(p=>p.type==='text')?.text;
    const check=plan?await checkFilm({film:file,pictures,plan},{geminiKey:key}):{severity:0,costMicros:0},cost=spent+check.costMicros;
    let next=check.severity===2?{id:job.id,cost,rejected:true}:{id:job.id,cost,done:true},held=claim;
    if(check.severity===2&&!job.first){
      // 다시 주문하기 전에 적어 둔다. 여기서 서버가 멈춰도 결함이 있는 영상을 보내거나 비용을 빠뜨리지 않는다.
      held=pack({id:job.id,cost,claimed:Date.now(),retaking:true});
      if(!await replace(claim,held))return {state:'running'};
      try{
        const id=await submitInteraction(key,{model,background:true,store:true,input:[...input.filter(p=>p.type!=='text').map(({type,mime_type,data})=>({type,mime_type,data})),
          {type:'text',text:plan+'\nA previous take was rejected for this fault: '+check.problem.slice(0,500)+'. Film it again without that fault; prefer a simpler, calmer version of the same action over a risky one.'}],
          response_format:{type:'video',aspect_ratio:job.ratio??'9:16',resolution:'720p',duration:feedMotionSeconds+'s'}});
        next={id,cost,first:{id:job.id,severity:check.severity}};
      }catch{/* 다시 찍지 못하면 실패로 끝낸다. */}
    }
    const stored=pack(next);
    if(!await replace(held,stored)||next.first)return {state:'running'};
    return this.poll(key,stored,download,replace);
  }
};
