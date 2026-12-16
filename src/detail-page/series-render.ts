import {panelDesigns,artCss} from './art-panels.ts';
import type {Block,DetailPage,Fact} from './schema.ts';
import type {CampaignTools} from './edition-render.ts';
import {highlightFacts,stories,treatments} from './campaign-layout.ts';
import {beautyGroup,condition} from './beauty-direction.ts';
import {edges,purposes,tones,type Frame} from './shoot.ts';

// Assign evidence once. No generated measurement, inferred ingredient, ranking
// or chart. Display the seller's conditions alongside any highlighted figures.
function groups(page:DetailPage,frames:Frame[]) {
  const spec=page.blocks.find(b=>b.type==='spec' && !b.sizeGuide);
  const facts=page.product.facts.filter(f=>spec?.type==='spec' && (!spec.keys||spec.keys.includes(f.key)) && f.showInSpec!==false && f.value);
  const beauty=page.product.category==='beauty';
  const visible=new Set(page.blocks.flatMap(b=>b.detailFocus?[]:b.type==='features'?b.items.map(v=>v.image):b.type==='empathy'?[b.image]:[]));
  const position=(purpose:string)=>frames.findIndex((f,i)=>f.purpose===purpose && visible.has(page.images[i].id));
  const evidence=position('evidence');
  const ingredients=position('ingredients');
  const notes=facts.filter(f=>condition.test(f.label));
  const metrics=beauty && notes.length && !notes.some(f=>/시안|예시|가상|미확인/.test(f.value!))
    ? facts.filter(f=>beautyGroup(f)==='measures' && f.value!.length<=9).slice(0,6):[];
  const formula=beauty && ingredients>0 ? facts.filter(f=>beautyGroup(f)==='formula' && f.value!.length<=44).slice(0,4):[];
  const screenFacts=page.campaign?.display ? facts.filter(f=>
    /화면|크기|해상도|곡률|주사율|응답\s*속도|패널|밝기|색역/.test(f.label) && f.value!.length<=15 &&
    !/%|배$|위$/.test(f.value!) && !condition.test(f.label)).slice(0,4) : [];
  const highlights=evidence>0 ? metrics.length?metrics:screenFacts.length?screenFacts:highlightFacts(page.campaign!.edition!.story,
    facts.filter(f=>!formula.includes(f) && !condition.test(f.label) && !/%|배$|위$/.test(f.value!))) : [];
  const fine=metrics.length && highlights.length ? notes : [];
  return {evidence,ingredients,highlights,formula,fine,remaining:facts.filter(f=>![...highlights,...fine,...formula].includes(f))};
}
const captions:Record<Frame['purpose'],string>={opening:'',application:'HOW TO USE',material:'TEXTURE',ingredients:'FORMULA',evidence:'DETAILS',context:'IN CONTEXT',finish:'',experience:'IN FOCUS'};

export function seriesSection(page:DetailPage,b:Block,{escape:e,rich:r,image,effect}:CampaignTools) {
  const {frames,edition}=page.campaign??{};
  if(!frames || !edition || !stories.includes(edition.story) || frames.length!==page.images.length ||
    !frames.every(f=>f && purposes.includes(f.purpose)&&tones.includes(f.tone)&&edges.includes(f.edge)))return;
  const {story,panels}=edition;
  const beauty=page.product.category==='beauty';
  const p=page.product;
  const data=groups(page,frames);
  const editorial=page.campaign?.editorial===true;
  const display=editorial && page.campaign?.display===true && !page.campaign.originals;
  const designs=editorial?panelDesigns(page,frames):undefined;
  const list=(facts:Fact[],cls:string)=>facts.length?'<dl class="s-'+cls+'">'+facts.map(f=>
    '<div><dt>'+e(f.label)+'</dt><dd>'+e(f.value!)+'</dd></div>').join('')+'</dl>':'';
  const html=(s?:string[])=>s?.map(r).join('<br>')??'';
  const paragraph=(s?:string[])=>s?.length?'<p>'+html(s)+'</p>':'';
  const brand=p.brandLine?'<div class="s-brand">'+e(p.brandLine)+'</div>':'';
  const shortName=p.brandLine && p.name.toLowerCase().startsWith(p.brandLine.toLowerCase()+' ')
    ? p.name.slice(p.brandLine.length).trim():p.name;
  const name=shortName && shortName!==p.brandLine?'<div class="s-name">'+e(shortName)+'</div>':'';
  const originals=editorial && page.campaign?.originals===true;
  const skin=(tone:Frame['tone'],cls:string,body:string)=>'<div class="s-page s-'+(display?'display':story)+' s-'+tone+' '+cls+(editorial?' art':'')+
    (originals?' s-original':'')+'">'+body+'</div>';
  const picture=(id:string,fx='')=>{
    const paper=originals && !b.photoEdits && page.images.find(im=>im.id===id)?.paperFrame;
    if(paper && [paper.width,paper.top,paper.bottom].every(n=>Number.isInteger(n)&&n>=0&&n<=640) &&
        paper.width>=80 && paper.bottom>paper.top && paper.bottom-paper.top<=paper.width*3){
      return '<figure class="s-sheet" style="aspect-ratio:'+paper.width+'/'+(paper.bottom-paper.top)+';--paper-top:'+
        (-100*paper.top/paper.width)+'%">'+image(id)+fx+'</figure>';
    }
    return '<figure>'+image(id)+fx+'</figure>';
  };
  if(b.type==='hero'){
    const f=b.photoEdits || b.image!==page.images[0].id?{...frames[0],edge:'none'}:frames[0];
    const shot=picture(b.image,effect);
    const title='<h1>'+html(b.title)+'</h1>';
    const lead=paragraph(b.lead);
    const top='<div class="s-mast">'+brand+name+'</div>';
    if(display){
      // Keep the panel at page width. Only a reviewed edge may blend into
      // the masthead. Unreviewed or retouched pixels stay entirely clear.
      return skin(f.tone,'ed-cover s-hero s-'+f.edge,top+shot+'<div class="screen-copy">'+title+lead+'</div>');
    }
    if(originals){
      const intro='<div class="s-opening">'+title+lead+'</div>';
      return skin(f.tone,'ed-cover s-hero s-none',top+(story==='craft'?shot+intro:intro+shot));
    }
    const under=f.edge==='bottom'||(f.edge==='none' && ['portrait','craft','taste'].includes(story));
    return skin(f.tone,'ed-cover s-hero s-'+f.edge,top+(under?shot+title:title+shot)+lead);
  }
  if(b.type==='spec'){
    if(!data.remaining.length)return '';
    return skin(frames.at(-1)!.tone,'s-spec','<h2>'+html(b.title)+'</h2>'+list(data.remaining,'record'));
  }
  if(b.type==='buy'){
    const o=p.offer;
    const policies=[...new Set([o.delivery,o.badge,...o.policies.map(v=>v.value && v.label+' '+v.value)].filter(Boolean))];
    return skin(editorial?frames.at(-1)!.tone:frames[0].tone,'s-close',effect+brand+'<h2>'+html(b.title)+'</h2>'+paragraph(b.lead)+name+
      (o.price!=null?'<strong>'+o.price.toLocaleString('ko-KR')+'원</strong>':'')+policies.map(v=>'<p>'+e(v!)+'</p>').join('')+
      (b.actionText?'<div class="s-action">'+e(b.actionText)+'<span>↗</span></div>':''));
  }
  const panel=(id:string|undefined,title:string,lines:string[])=>{
    const pos=page.images.findIndex(im=>im.id===id);
    if(!id||pos<0)return '';
    const f=frames[pos],purpose=f.purpose;
    const form=treatments.includes(panels[pos])?panels[pos]:'spread';
    const marker=beauty?captions[purpose]:purpose==='application'?'IN USE':purpose==='material'?'MATERIAL':purpose==='evidence'?'DETAILS':'';
    const eyebrow=marker&&!editorial?'<div class="s-kicker">'+marker+'</div>':'';
    const head=eyebrow+'<h2>'+title+'</h2>';
    const desc=paragraph(lines);
    const shot=picture(id);
    const chapter=purpose==='ingredients' && pos===data.ingredients && data.formula.length;
    const proof=pos===data.evidence && data.highlights.length;
    const tone=f.tone;
    const edge=b.photoEdits?'none':f.edge;
    const frame=(style:string,body:string)=>skin(tone,'s-panel s-'+style+' s-'+edge,body);
    const manual=b.photoLayout;
    const custom=manual==='left'||manual==='right'||manual==='full'||manual==='inset' ? manual : undefined;
    if(display && !custom && !b.detailFocus){
      const note=title||desc?'<div class="screen-copy">'+head+desc+'</div>':'';
      const figures=proof?list(data.highlights,'figures')+list(data.fine,'notes'):'';
      const before=edge==='top' || (edge==='none' && purpose==='material');
      return frame('screen s-'+purpose,(before ? note+shot : shot+note)+figures);
    }
    const focal=b.detailFocus;
    if(focal){
      const coords=[focal.x,focal.y].every(n=>Number.isFinite(n)&&n>=0&&n<=100);
      const active=originals && focal.image===id && coords && !b.photoEdits && !custom;
      const note='<div class="art-note">'+head+desc+'</div>';
      if(!active)return frame(custom??'full',shot+note);
      const focus='<div class="s-loupe" style="--x:'+focal.x+'%;--y:'+focal.y+'%"><figure>'+image(id)+'</figure></div>';
      const style=pos%3===1?'s-reverse':pos%3===2?'s-ribbon':'s-forward';
      return skin('ink','s-panel s-lens '+style,focus+note);
    }
    if(designs && (custom || (!proof && !chapter))){
      const copy=title||desc?'<div class="art-note">'+head+desc+'</div>':'';
      const layout=custom??designs[pos];
      const above=layout==='intro'||layout==='texture';
      const extras=(proof?list(data.highlights,'figures')+list(data.fine,'notes'):'')+
        (chapter?list(data.formula,'actives'):'');
      return frame(layout,(above?copy+shot:shot+copy)+extras);
    }
    if(proof){
      // Keep the product unobscured. Short proof points flank the still life,
      // long lines and context always have the full width of the page.
      const brief=data.highlights.filter(f=>f.label.length<=9 && f.value!.length<=8);
      if(beauty && brief.length>=2){
        const mid=Math.ceil(brief.length/2);
        const focus='<div class="s-orbit">'+list(brief.slice(0,mid),'side')+shot+list(brief.slice(mid),'side')+'</div>';
        const extra=data.highlights.filter(f=>!brief.includes(f));
        return frame('proof',head+desc+focus+list(extra,'figures')+list(data.fine,'notes'));
      }
      if(editorial && story==='movement')return frame('proof s-track',head+desc+list(data.highlights,'figures')+shot+list(data.fine,'notes'));
      return frame('proof',head+desc+shot+list(data.highlights,'figures')+list(data.fine,'notes'));
    }
    if(chapter)return frame('formula',head+shot+list(data.formula,'actives')+desc);
    if(form==='rail' && !beauty && f.edge==='none')return frame('rail',shot+'<div>'+head+desc+'</div>');
    if(beauty && purpose==='experience' && f.edge==='none')return frame('portrait-note',shot+'<div>'+head+desc+'</div>');
    if(purpose==='finish')return frame('final',shot+head+desc);
    if(f.edge==='top')return frame('sweep',head+desc+shot);
    if(f.edge==='bottom')return frame('sweep',shot+head+desc);
    if(form==='journal'||form==='sequence'||form==='band')return frame('lead',head+desc+shot);
    if(form==='margin'||form==='plate')return frame('print',shot+head+desc);
    return frame('plain',shot+head+desc);
  };
  if(b.type==='features')return b.items.map(v=>panel(v.image,r(v.title),v.body)).join('');
  if(b.type==='empathy')return panel(b.image,html(b.title),b.answer);
}

export const seriesCss=String.raw`
.s-page{position:relative;isolation:isolate;overflow:hidden;--bg:var(--dark);--fg:var(--paper);--hint:var(--foil);background:var(--bg);color:var(--fg);text-align:center;line-break:strict;word-break:keep-all;overflow-wrap:anywhere}
.s-paper{--bg:var(--paper);--fg:var(--dark);--hint:var(--dark)}
.s-page :is(h1,h2,p,div,dt,dd){text-wrap:balance}
.s-page .s-brand{font:normal 66px/1.12 Georgia,"Times New Roman",serif;letter-spacing:.092em}
.s-page .s-mast{padding:67px 55px 0}
.s-page .s-name{font-size:31px;font-weight:500;line-height:1.45;letter-spacing:.025em}
.s-page .s-brand+.s-name{margin-top:14px;color:var(--hint)}
.s-page.s-hero h1{font-size:64px;letter-spacing:-.05em;line-height:1.24;padding:38px 55px 44px;font-weight:700}
.s-page h2{line-height:1.3;font-size:52px;letter-spacing:-.045em;font-weight:700;padding:0 55px}
.s-page p{margin:0;font-size:34px;font-weight:400;line-height:1.58;padding:20px 61px 0}
.s-page.s-hero p{font-size:38px;line-height:1.42;padding:48px 72px 61px}
.s-hero.s-bottom h1+p,.s-hero.s-none h1+p{padding-top:0}
.s-hero.s-bottom .s-mast,.s-hero.s-none .s-mast{padding-bottom:37px}
.s-page figure{isolation:isolate;position:relative}
.s-page figure::after{content:"";position:absolute;inset:0;pointer-events:none;z-index:1}
.s-top figure::after{background:linear-gradient(var(--bg),transparent 19%)}
.s-bottom figure::after{background:linear-gradient(transparent 81%,var(--bg))}
.s-page .s-kicker{margin-bottom:21px;font:500 24px/1.15 Georgia,serif;letter-spacing:.21em;color:var(--hint)}
.s-panel{padding:73px 0 82px}
.s-panel.s-plain,.s-sweep.s-bottom,.s-final{padding-top:0}
.s-panel.s-lead,.s-sweep.s-top{padding-bottom:0}
.s-panel figure+*{margin-top:55px}
.s-panel.s-bottom figure+*{margin-top:15px}
.s-panel p+figure{margin-top:54px}
.s-panel.s-top p+figure{margin-top:18px}
.s-panel.s-print figure{margin:0 66px}
.s-panel.s-rail{display:grid;align-items:center;grid-template-columns:55% 1fr;padding:44px 0}
.s-rail figure+div{margin:0;padding:0 35px}
.s-rail :is(h2,p){padding-left:0;padding-right:0;text-align:left}
.s-rail h2{font-size:46px}
.s-rail p{font-size:32px}
.s-figures,.s-actives,.s-record,.s-notes{margin:0 58px;padding:0}
.s-page :is(dt,dd){margin:0;line-height:1.4}
.s-page :is(.s-figures,.s-actives){display:grid;grid-template-columns:repeat(auto-fit,minmax(265px,1fr));gap:0}
.s-figures>div,.s-actives>div{padding:35px 17px;border-top:1px solid color-mix(in srgb,currentColor 30%,transparent)}
.s-figures dt{font-size:30px}
.s-figures dd{font-size:49px;font-weight:500;letter-spacing:-.035em;color:var(--hint);margin-top:8px}
.s-formula h2+figure{margin-top:45px}
.s-actives dt{font-size:36px;font-weight:700}
.s-actives dd{font-size:29px;margin-top:11px}
.s-notes>div{font-size:25px;display:flex;gap:24px;text-align:left;margin-top:11px}
.s-notes dt{flex:0 0 25%}
.s-spec{padding:68px 0 80px}
.s-spec h2{font-size:44px;text-align:left;margin-bottom:42px}
.s-record>div{display:grid;text-align:left;grid-template-columns:28% 1fr;gap:20px;padding:24px 0;border-top:1px solid color-mix(in srgb,currentColor 25%,transparent);font-size:31px}
.s-record dt{font-weight:700}
.s-close{padding:100px 54px 110px}
.s-close h2{padding:0;margin:35px 0 28px;font-size:55px}
.s-close strong{display:block;font-size:54px;line-height:1.3;margin:27px 0}
.s-close .s-action{display:inline-flex;max-width:100%;gap:55px;justify-content:space-between;align-items:center;font-weight:700;font-size:35px;letter-spacing:-.025em;margin-top:47px;padding:22px 38px;background:var(--fg);color:var(--bg)}
.s-ink.s-close .s-action{background:var(--foil)}
.s-movement,.s-method{text-align:left}
.s-movement .s-brand{font:900 italic 88px/1 Arial,sans-serif;letter-spacing:-.05em}
.s-movement.s-hero h1{background:var(--foil);color:var(--dark);font-weight:900;letter-spacing:-.07em;padding:29px 54px}
.s-movement.s-hero .s-mast{padding-bottom:42px}
.s-movement.s-hero h1+p{padding-top:40px}
.s-movement.s-panel .s-kicker,.s-method.s-panel .s-kicker{padding-left:55px}
.s-movement.s-panel h2{font-size:59px;font-weight:900;letter-spacing:-.06em}
.s-movement.s-close .s-action{border-radius:0}
.s-silhouette .s-mast,.s-craft .s-mast{margin-bottom:20px}
.s-silhouette.s-hero figure{margin-inline:58px}
.s-silhouette.s-hero h1,.s-craft.s-hero h1{font-weight:500}
.s-portrait.s-hero h1{color:var(--hint)}
.s-page.s-routine .s-mast{padding-top:76px}
.s-page.s-routine h1{font-weight:500;font-size:60px;line-height:1.34}
.s-page.s-hero.s-bottom h1{padding-top:20px;padding-bottom:24px}
.s-page.s-hero.s-bottom h1+p{padding-bottom:46px}
.s-page.s-routine.s-top .s-mast{padding-top:60px}
.s-page.s-routine.s-top h1{padding-bottom:8px}
.s-page.s-hero.s-bottom figure::after{background:linear-gradient(var(--bg),transparent 11%,transparent 80%,var(--bg))}
.s-page.s-routine.s-bottom .s-mast{padding-bottom:17px}
.s-orbit{display:grid;grid-template-columns:21% 58% 21%;align-items:stretch;margin-top:38px;background:radial-gradient(ellipse at center,color-mix(in srgb,var(--hint) 25%,var(--bg)),var(--bg) 73%)}
.s-orbit figure{mask-image:radial-gradient(ellipse at center,#000 54%,transparent 72%)}
.s-side{display:flex;justify-content:space-evenly;flex-direction:column;gap:20px;margin:0;padding:16px 8px}
.s-side dt{font-size:29px;opacity:.91}
.s-side dd{font:500 41px/1.26 Georgia,P,sans-serif;letter-spacing:-.035em;color:var(--hint);margin-top:9px}
.s-orbit+.s-figures{display:flex;justify-content:center;border-block:1px solid color-mix(in srgb,currentColor 28%,transparent);padding:25px 0}
.s-orbit+.s-figures>div{display:flex;flex-wrap:wrap;align-items:center;justify-content:center;gap:28px;padding:6px 20px;border:none}
.s-orbit+.s-figures dd{font-size:36px;margin:0}
.s-page.s-portrait-note{padding:0 0 72px}
.s-page.s-portrait-note figure{margin-left:128px}
.s-page.s-portrait-note>div{text-align:left;padding:0 76px}
.s-page.s-portrait-note :is(h2,p){padding-inline:0}
.s-page.s-portrait-note .s-kicker{display:block}
.s-page.s-portrait-note .s-kicker:before,.s-page.s-portrait-note .s-kicker:after{display:none}
.s-page.s-formula,.s-page.s-proof{padding-block:62px}
.s-movement .s-kicker{font-weight:800;color:var(--hint)}
.s-movement.s-rail .s-kicker{padding-left:0}
.s-movement.s-panel.s-rail h2{font-size:44px}
.s-page.s-movement.s-bottom h1{padding-block:34px}
.s-page .s-figures>div:last-child:nth-child(odd){grid-column:1/-1}
.s-ink.s-routine .s-kicker{display:flex;align-items:center;justify-content:center;gap:22px}
.s-ink.s-routine .s-kicker:before,.s-ink.s-routine .s-kicker:after{content:"";width:60px;height:1px;background:var(--hint);opacity:.56}

`+artCss+String.raw`
.s-display.art{--screen-glow:color-mix(in srgb,var(--hint) 10%,var(--bg));background:var(--bg);color:var(--fg)}
.s-display.art .s-brand{font:600 35px/1.25 P,sans-serif;letter-spacing:.05em}
.s-display.art.s-hero .s-mast{display:flex;align-items:baseline;justify-content:center;flex-wrap:wrap;gap:10px 27px;padding:50px 123px 40px;background:radial-gradient(ellipse at top,var(--screen-glow),transparent 75%)}
.s-display.art .s-name{font-size:37px;line-height:1.24;font-weight:600;letter-spacing:-.01em;margin:0;color:var(--fg)}
.s-display.art .s-brand{color:var(--hint)}
.s-display.art.s-hero figure,.s-display.art.s-screen figure{margin:0}
.s-display.art .screen-copy{padding:54px 55px 70px;text-align:center;margin:0;background:radial-gradient(ellipse at top,var(--screen-glow),transparent 76%)}
.s-display.art .screen-copy :is(h1,h2){font-weight:650;line-height:1.22;letter-spacing:-.045em;padding:0;margin:0;text-wrap:balance}
.s-display.art .screen-copy h1{font-size:67px}
.s-display.art .screen-copy h2{font-size:53px}
.s-display.art .screen-copy p{font-size:34px;line-height:1.5;padding:0;margin:22px 0 0;opacity:.85}
.s-display.art .screen-copy h2:empty{display:none}
.s-display.art .screen-copy h2:empty+p{margin-top:0}
.s-display.art.s-screen{padding:0}
.s-display.art.s-screen .s-figures{padding-bottom:40px}
.s-display.art.s-screen .s-figures dd{font-weight:650;font-size:55px}
.s-display.art.s-screen .screen-copy:has(+figure){background:none;padding:62px 59px 44px;border-top:1px solid var(--rule)}
.s-display.art:is(.s-material,.s-context) .screen-copy{text-align:left}
.s-display.art:is(.s-material,.s-context) h2{color:var(--hint)}
.s-display.art.s-close{background:radial-gradient(ellipse at bottom,var(--screen-glow),transparent 78%),var(--bg);border-top:1px solid var(--rule);padding:85px 52px}
.s-display.art.s-close .s-action{border-radius:99px;background:var(--fg);color:var(--bg);font-size:32px}
`;
