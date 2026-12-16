import {accentsFor,traceDiagram} from './publication-motion.ts';
import {canvas,exportFileName,mount,rasterSection,videoMime} from './export.ts';
import {renderDetailPage,type RenderOptions} from './render.ts';
import {lightPhoto,productAccent,motionNames} from './motion-art.ts';
import type {DetailPage} from './schema.ts';

export const movieWidth=720, movieHeight=1280;
const fps=24;
type Area={x:number;y:number;w:number;h:number;round:boolean;topic:string;diagram:string};
type Strip={image:HTMLCanvasElement;top:number;areas:Area[]};
export type PageMovie={
  seconds:number;label:string;
  draw:(ctx:CanvasRenderingContext2D,seconds:number)=>void;
  dispose:()=>void;
};
export function camera(height:number){
  const travel=Math.max(0,height-movieHeight);
  const seconds=Math.min(30,Math.max(6,Math.ceil(3.6+travel/320)));
  // Hold both the opening and the purchase panel. Ease only the start
  // and end of travel so the centre of a long page stays legible.
  function offset(time:number){
    const t=Math.min(1,Math.max(0,(time-1.65)/(seconds-3.45)));
    const ramp=.105;
    const at=(v:number)=>v*v/(2*ramp);
    const distance=t<ramp?at(t):t>1-ramp?1-ramp-at(1-t):t-ramp/2;
    return Math.round(travel*distance/(1-ramp));
  }
  return {seconds,offset};
}

function photoAreas(section:HTMLElement,scale:number){
  const parent=section.getBoundingClientRect();
  const areas:Area[]=[];
  for(const img of section.querySelectorAll('img,[data-diagram]')){
    const diagram=img.getAttribute('data-diagram')??'';
    const panel=img.closest('[data-topic]');
    if(!diagram && panel?.querySelector('[data-diagram]'))continue;
    if(img.closest('.size-guide,table,.s-record,.s-spec,.s-close'))continue;
    const box=img.getBoundingClientRect();
    const frame=img.closest('figure')?.getBoundingClientRect()??parent;
    const left=Math.max(parent.left,frame.left,box.left), top=Math.max(parent.top,frame.top,box.top);
    const w=Math.min(parent.right,frame.right,box.right)-left;
    const h=Math.min(parent.bottom,frame.bottom,box.bottom)-top;
    if(w<105||h<75)continue;
    areas.push({diagram,topic:panel?.getAttribute('data-topic')??'',x:(left-parent.left)*scale,y:(top-parent.top)*scale,w:w*scale,h:h*scale,
      round:!!img.closest('.s-lens:not(.s-reverse,.s-ribbon,.s-method,.s-movement)')});
  }
  return areas;
}

export async function prepareMovie(page:DetailPage,signal:AbortSignal,fonts:RenderOptions['fonts']):Promise<PageMovie>{
  const effect=productAccent(page.product.category,page.product.name,page.campaign?.edition?.story);
  const tint=({emerald:'#f2c65c',ice:'#6ddafa',midnight:'#b9dcff',wine:'#ffa7bf',gold:'#ffd788',lilac:'#d2baff',
    peach:'#ffc3a6',graphite:'#ff7042',natural:'#f6dfaf'})[page.campaign?.palette??'natural'];
  const m=await mount(renderDetailPage(page,{mode:'static',fonts,readable:true,hideEmpty:true}),signal);
  const strips:Strip[]=[];
  const dispose=()=>{for(const s of strips)s.image.width=1;strips.length=0;};
  let height=0,openingPad=0;
  // Avoid a half-visible line of copy at the bottom of the first held frame.
  // Extend the first scanline instead of shrinking the artwork.
  const crossing:number[]=[];
  try{
    if(Array.from(m.doc.images).some(img=>!img.naturalWidth))throw Error('EXPORT_IMAGE_UNAVAILABLE');
    const elements=[...m.doc.querySelectorAll<HTMLElement>('#page > section')].filter(el=>el.offsetHeight>0);
    const total=elements.reduce((n,s)=>n+s.offsetHeight,0);
    // Bound the decoded strip cache even on long ten-shot pages. Do not
    // allocate a single page-height canvas or keep encoded frames in memory.
    const width=Math.min(movieWidth,Math.floor(Math.sqrt(12000000*860/Math.max(1,total))));
    if(!total||width<240)throw Error('MOVIE_SIZE');
    for(const section of elements){
      const scale=movieWidth/860;
      const areas=photoAreas(section,scale);
      if(height<movieHeight){
        const y=section.getBoundingClientRect().top;
        for(const el of section.querySelectorAll('h1,h2,p,dt,dd,.s-action,.s-name')){
          const rect=el.getBoundingClientRect();
          const start=height+(rect.top-y)*scale,end=height+(rect.bottom-y)*scale;
          if(start>movieHeight-138&&start<movieHeight+6&&end>movieHeight-6)crossing.push(start);
        }
      }
      const pixels=Math.min(width,Math.floor(8190*860/section.offsetHeight));
      if(pixels<200)throw Error('MOVIE_SIZE');
      const image=await rasterSection(m.doc,section,signal,pixels);
      strips.push({image,top:height,areas});
      height+=Math.round(image.height*movieWidth/image.width);
    }
    signal.throwIfAborted();
  }catch(error){dispose();throw error;}
  finally{m.dispose();}
  if(height>movieHeight&&crossing.length)openingPad=Math.ceil(movieHeight+10-Math.min(...crossing));
  const {seconds,offset}=camera(height+openingPad);
  const cues=strips.flatMap(strip=>strip.areas);
  const accents=accentsFor(cues,effect);
  const names=[...accents.values()].map(v=>v==='range'?'화면비 비교':v==='pair'?'두 입력 전환':motionNames[v]);
  return {seconds,label:names.join(' · ')||'페이지 보기',dispose,draw(g,time){
    const y0=Math.max(0,Math.round((movieHeight-height)/2))+openingPad-offset(time);
    g.fillStyle='#101621';g.fillRect(0,0,movieWidth,movieHeight);
    if(y0>0&&openingPad)g.drawImage(strips[0].image,0,0,strips[0].image.width,1,0,0,movieWidth,y0);
    for(const [i,strip] of strips.entries()){
      const y=y0+strip.top,h=(strips[i+1]?.top??height)-strip.top;
      if(y>=movieHeight||y+h<=0)continue;
      g.drawImage(strip.image,0,y,movieWidth,h);
      for(const area of strip.areas){
        const accent=accents.get(cues.indexOf(area));
        if(!accent)continue;
        if(y+area.y>=movieHeight||y+area.y+area.h<=0)continue;
        g.save();
        g.translate(area.x,y+area.y);
        g.beginPath();
        if(area.round)g.ellipse(area.w/2,area.h/2,area.w/2,area.h/2,0,0,Math.PI*2);
        else g.rect(0,0,area.w,area.h);
        g.clip();
        if(accent==='range'||accent==='pair'){
          const center=y+area.y+area.h/2;
          const progress=height<=movieHeight?time/seconds:(.86-center/movieHeight)/.58;
          traceDiagram(g,accent,area.w,area.h,progress,tint);
        }else lightPhoto(g,accent,area.w,area.h,time+i*.72,tint);
        g.restore();
      }
    }
  }};
}

async function recordMovie(movie:PageMovie,mime:string,signal:AbortSignal,progress:(n:number)=>void){
  signal.throwIfAborted();
  const {c,g}=canvas(movieWidth,movieHeight);
  const stream=c.captureStream(fps);
  try{
    const rec=new MediaRecorder(stream,{mimeType:mime,videoBitsPerSecond:4_500_000});
    return await new Promise<Blob>((resolve,reject)=>{
      const chunks:Blob[]=[];
      let timer=0,done=false,ending=false;
      const cancel=()=>fail(signal.reason??Error('CANCELLED'));
      const visible=()=>{if(document.hidden)fail(Error('MOVIE_BACKGROUND'));};
      const watchdog=window.setTimeout(()=>fail(Error('MOVIE_TIMEOUT')),(movie.seconds+10)*1000);
      function cleanup(){
        done=true;clearTimeout(timer);clearTimeout(watchdog);
        signal.removeEventListener('abort',cancel);document.removeEventListener('visibilitychange',visible);
        rec.ondataavailable=null;rec.onstop=null;rec.onerror=null;
      }
      function fail(e:unknown){
        if(done)return;
        cleanup();
        if(rec.state!=='inactive')try{rec.stop();}catch{/* recorder already stopped */}
        reject(e);
      }
      rec.ondataavailable=e=>{if(e.data.size)chunks.push(e.data);};
      rec.onerror=()=>fail(Error('MOVIE_CODEC'));
      rec.onstop=()=>{
        const blob=new Blob(chunks,{type:rec.mimeType||mime});
        if(!ending||blob.size<1024)return fail(Error('MOVIE_CODEC'));
        cleanup();resolve(blob);
      };
      signal.addEventListener('abort',cancel,{once:true});
      document.addEventListener('visibilitychange',visible);
      try{
        visible();if(done)return;
        rec.start(500);
        const start=performance.now();
        let last=-1;
        function frame(){
          try{
            if(done)return;
            const elapsed=(performance.now()-start)/1000;
            const n=Math.min(movie.seconds*fps,Math.floor(elapsed*fps));
            if(n!==last){
              movie.draw(g,n/fps);
              if(n%fps===0||last<0||Math.floor(last/fps)!==Math.floor(n/fps))progress(Math.round(n*100/(movie.seconds*fps)));
              last=n;
            }
            if(elapsed>=movie.seconds){ending=true;rec.stop();return;}
            timer=window.setTimeout(frame,Math.max(4,(n+1)*1000/fps-(performance.now()-start)));
          }catch(e){fail(e);}
        }
        frame();
      }catch(e){fail(e);}
    });
  }finally{
    for(const track of stream.getTracks())track.stop();
    c.width=1;
  }
}

export async function movieFile(movie:PageMovie,signal:AbortSignal,progress:(n:number)=>void){
  const mime=videoMime();
  if(!mime)throw Error('VIDEO_UNSUPPORTED');
  let blob:Blob;
  try{blob=await recordMovie(movie,mime,signal,progress);}
  catch(e){
    signal.throwIfAborted();
    const fallback='video/webm;codecs=vp8';
    if(document.hidden||mime===fallback||!MediaRecorder.isTypeSupported(fallback)||
        (e instanceof Error && !['MOVIE_CODEC','NotSupportedError'].includes(e.message)&&e.name!=='NotSupportedError'))throw e;
    blob=await recordMovie(movie,fallback,signal,progress);
  }
  signal.throwIfAborted();
  const ext=blob.type.startsWith('video/mp4')?'mp4':'webm';
  return new File([blob],exportFileName('motion',ext),{type:'video/'+ext});
}
