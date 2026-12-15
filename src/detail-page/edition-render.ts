import type {Block,DetailPage} from './schema.ts';
import {highlightFacts,stories,treatments} from './campaign-layout.ts';

export type CampaignTools = {escape:(s:string)=>string;rich:(s:string)=>string;image:(id:string)=>string;effect:string};

// Markup is generated from an allowlist, never model HTML or free-form style values.
// Keep every section self-contained: downloads serialize them one at a time.
export function editionSection(page:DetailPage,b:Block,{escape:e,rich:r,image,effect}:CampaignTools) {
  const edition=page.campaign?.edition;
  if(!edition || !stories.includes(edition.story)) return;
  const {story,panels}=edition;
  const p=page.product;
  const wrap=(s:string)=>'<div class="ed ed-'+story+'">'+s+'</div>';
  const lines=(s?:string[])=>s?.map(r).join('<br>')??'';
  const paragraph=(s?:string[])=>s?.length?'<p>'+lines(s)+'</p>':'';
  const heading=lines(b.title);
  const name='<div class="ed-name">'+e(p.name)+'</div>';
  const signature=p.brandLine?'<div class="ed-brand">'+e(p.brandLine)+'</div>':'';
  const photo=(id?:string,fx='')=>id?'<figure>'+image(id)+fx+'</figure>':'';
  if (b.type==='hero') {
    const frame=photo(b.image,effect);
    const title='<h1>'+heading+'</h1>'+paragraph(b.lead);
    const hook='<div class="ed-hook">'+title+'</div>';
    const mast='<div class="ed-mast">'+signature+name+'</div>';
    switch(story) {
      case 'portrait': return wrap('<div class="ed-cover">'+frame+'<div class="ed-caption">'+mast+hook+'</div></div>');
      case 'silhouette': return wrap('<div class="ed-cover">'+mast+frame+hook+'</div>');
      case 'craft': return wrap('<div class="ed-cover"><div class="ed-caption">'+signature+title+name+'</div>'+frame+'</div>');
      case 'movement': return wrap('<div class="ed-cover">'+mast+hook+frame+'</div>');
      case 'routine': return wrap('<div class="ed-cover">'+signature+frame+'<div class="ed-caption">'+title+name+'</div></div>');
      case 'setting': return wrap('<div class="ed-cover">'+hook+frame+mast+'</div>');
      case 'method': return wrap('<div class="ed-cover"><div class="ed-caption">'+mast+hook+'</div>'+frame+'</div>');
      case 'taste': return wrap('<div class="ed-cover">'+frame+hook+mast+'</div>');
    }
  }
  const feature=(id:string|undefined,title:string,body:string[])=>{
    const pos=page.images.findIndex(im=>im.id===id);
    const panel=treatments.includes(panels[pos]) ? panels[pos] : 'spread';
    const end=page.campaign?.roles[pos]==='finish'?' folio-coda':'';
    const step=panel==='sequence'?'<span class="ed-step">'+String(panels.slice(0,pos+1).filter(v=>v==='sequence').length).padStart(2,'0')+'</span>':'';
    const copy='<div class="ed-text">'+step+'<h2>'+title+'</h2>'+paragraph(body)+'</div>';
    const lead=panel==='band'||panel==='journal'||panel==='sequence';
    const frame=photo(id);
    return '<div class="ed-panel ed-'+panel+end+'">'+(lead?copy+frame:frame+copy)+'</div>';
  };
  if(b.type==='features') {
    if(b.items.length===2) return wrap('<div class="ed-pair">'+b.items.map(v=>
      '<div>'+photo(v.image)+'<h2>'+r(v.title)+'</h2>'+paragraph(v.body)+'</div>').join('')+'</div>');
    return wrap(b.items.map(v=>feature(v.image,r(v.title),v.body)).join(''));
  }
  if(b.type==='empathy') return wrap(feature(b.image,heading,b.answer));
  if(b.type==='spec') {
    const facts=p.facts.filter(f=>f.value && f.showInSpec!==false && (!b.keys || b.keys.includes(f.key)));
    const highlights=highlightFacts(story,facts);
    const list=(rows:typeof facts,cls:string)=>rows.length?'<dl class="'+cls+'">'+rows.map(f=>
      '<div><dt>'+e(f.label)+'</dt><dd>'+e(f.value!)+'</dd></div>').join('')+'</dl>':'';
    return wrap('<div class="ed-facts"><h2>'+heading+'</h2>'+list(highlights,'ed-values')+
      list(facts.filter(f=>!highlights.includes(f)),'ed-record')+'</div>');
  }
  if(b.type==='buy') {
    const o=p.offer;
    const policies=[...new Set([o.delivery,o.badge,...o.policies.map(v=>v.value && v.label+' '+v.value)].filter(Boolean))];
    const price=o.price!=null?'<strong>'+o.price.toLocaleString('ko-KR')+'원</strong>':'';
    const action=b.actionText?'<div class="ed-action">'+e(b.actionText)+'<span aria-hidden="true">↗</span></div>':'';
    return wrap('<div class="ed-close folio-end">'+effect+'<div>'+signature+'<h2>'+heading+'</h2>'+paragraph(b.lead)+
      name+policies.map(v=>'<p>'+e(v!)+'</p>').join('')+'</div><div>'+price+action+'</div></div>');
  }
}

export const editionCss=`
.ed{text-align:left;letter-spacing:-.025em}
.ed h1,.ed h2,.ed p,.ed-name,.ed-brand{text-wrap:balance;word-break:keep-all;overflow-wrap:anywhere}
.ed h1{font-size:64px;font-weight:700;line-height:1.25}
.ed h2{font-size:50px;line-height:1.32}
.ed p{font-size:34px;line-height:1.5;margin-top:17px}
.ed .ed-brand{font:500 64px/1.12 Georgia,"Times New Roman",serif;letter-spacing:.045em;margin-bottom:18px}
.ed-name{font-size:33px;line-height:1.42;font-weight:500}
.ed .ed-cover{position:relative}
body:not(.static) .folio[data-motion] .ed-cover figure img{animation:folioPush 6s ease-in-out infinite}
body:not(.static) .folio.mo:not(.run) .ed-cover figure img{animation-play-state:paused}
.ed-portrait .ed-caption,.ed-method .ed-caption{display:grid;grid-template-columns:39% 1fr;align-items:center;padding:56px 48px;gap:34px;background:var(--dark);color:var(--paper)}
.ed-portrait .ed-mast,.ed-method .ed-mast{padding-right:26px;border-right:1px solid var(--foil)}
.ed-portrait .ed-caption .ed-brand,.ed-method .ed-caption .ed-brand{font-size:46px}
.ed-portrait .ed-name,.ed-method .ed-name{font-size:30px}
.ed-portrait .ed-hook,.ed-method .ed-hook{color:var(--foil)}
.ed-portrait h1,.ed-method h1{font-size:54px}
.ed-silhouette .ed-cover{text-align:center;padding:65px 62px 78px}
.ed-silhouette .ed-mast{margin-bottom:43px}
.ed-silhouette .ed-name{letter-spacing:.035em}
.ed-silhouette .ed-hook{margin-top:48px}
.ed-silhouette h1,.ed-silhouette h2{font-weight:500;letter-spacing:-.055em}
.ed-silhouette .ed-hook:before{content:"";display:block;margin:0 auto 36px;width:1px;height:64px;background:currentColor}
.ed-craft .ed-cover{background:var(--dark);color:var(--paper);padding:67px 0 0 64px}
.ed-craft .ed-caption{padding:0 64px 52px 0}
.ed-craft .ed-name,.ed-routine .ed-name{margin-top:22px}
.ed-craft .ed-brand{color:var(--foil)}
.ed-movement .ed-mast{background:var(--dark);color:var(--paper);padding:44px 50px}
.ed-movement .ed-brand{font:950 italic 86px/1 Arial,sans-serif;letter-spacing:-.05em}
.ed-movement .ed-hook{background:var(--foil);padding:24px 50px}
.ed-movement h1,.ed-movement h2{font-weight:900}
.ed-routine .ed-cover{background:radial-gradient(ellipse at center,#ffffff2a,transparent 68%),var(--dark);color:var(--paper);text-align:center;padding:0 0 78px}
.ed-routine .ed-cover .ed-brand{padding:62px 44px 35px;margin:0}
.ed-routine .ed-caption{padding:52px 50px 0}
.ed-routine h1{color:var(--foil);font-weight:550}
.ed-setting .ed-hook,.ed-taste .ed-hook{padding:60px 55px 42px}
.ed-setting .ed-mast,.ed-taste .ed-mast{padding:34px 55px 58px;text-align:right}
.ed-setting .ed-cover figure{margin-right:50px}
.ed-method .ed-cover figure{margin:50px}
.ed-taste .ed-hook{text-align:center;padding-bottom:26px}
.ed-taste .ed-mast{text-align:center;padding-top:0}
.ed .ed-panel{background:var(--paper);color:var(--dark)}
.ed .ed-spread .ed-text{display:grid;grid-template-columns:42% 1fr;gap:30px;align-items:center;padding:54px 48px 70px}
.ed .ed-spread p{margin:0;border-left:1px solid currentColor;padding-left:30px}
.ed .ed-rail,.ed .ed-sequence{display:grid;grid-template-columns:57% 1fr;align-items:center;padding:55px 0;background:var(--dark);color:var(--paper)}
.ed .ed-rail .ed-text,.ed .ed-sequence .ed-text{padding:25px 38px}
.ed .ed-rail h2,.ed .ed-sequence h2{font-size:45px;color:var(--foil)}
.ed .ed-rail p,.ed .ed-sequence p{font-size:32px}
.ed .ed-sequence{grid-template-columns:43% 1fr}
.ed-step{font:italic 64px/1.4 Georgia,serif;display:block;margin-bottom:20px}
.ed .ed-margin{padding:62px 0 60px 94px}
.ed-margin .ed-text{padding:36px 52px 0 0}
.ed .ed-journal{padding:60px 84px 0 0}
.ed-journal .ed-text{padding:0 0 40px 55px}
.ed .ed-plate{text-align:center;padding:74px 63px}
.ed-plate .ed-text{margin:46px 0 0}
.ed .ed-band{background:var(--dark);color:var(--paper);padding:50px 0 0}
.ed-band .ed-text{padding:0 54px 44px}
.ed-band h2{color:var(--foil)}
.ed-pair{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:22px;padding:62px 36px;background:var(--dark);color:var(--paper)}
.ed-pair>div+div{margin-top:88px}
.ed-pair h2{font-size:40px;margin-top:34px}
.ed-pair p{font-size:31px}
.ed-facts{padding:65px 56px 70px;border-top:1px solid #8885}
.ed-facts h2{font-size:42px;margin-bottom:40px}
.ed-values{display:grid;grid-template-columns:repeat(2,1fr);gap:1px;background:#8886;border:1px solid #8886;margin-bottom:40px}
.ed-values>div{padding:34px 24px;background:var(--paper)}
.ed-values>div:last-child:nth-child(odd){grid-column:1/-1}
.ed-values dt{font-size:28px;font-weight:500}
.ed-values dd{font-size:39px;line-height:1.4;font-weight:650;margin-top:8px}
.ed-portrait .ed-values>div,.ed-method .ed-values>div{background:var(--dark);color:var(--paper)}
.ed-portrait .ed-values dd,.ed-method .ed-values dd{color:var(--foil)}
.ed-record>div{display:grid;grid-template-columns:30% 1fr;gap:21px;border-top:1px solid #8886;padding:21px 0;font-size:30px;line-height:1.47}
.ed-record dt{font-weight:600}
.ed .ed-close{background:var(--dark);color:var(--paper);padding:74px 54px}
.ed-close .ed-brand{font-size:43px;color:var(--foil)}
.ed-close .ed-name{margin-top:24px}
.ed-close strong{margin-top:29px;font-size:47px;display:block}
.ed-action{display:inline-flex;max-width:100%;align-items:center;justify-content:space-between;gap:36px;padding:25px 36px;margin-top:40px;background:var(--foil);color:var(--dark);font-size:35px;font-weight:650;line-height:1.36}
.ed-silhouette .ed-close,.ed-routine .ed-close,.ed-taste .ed-close{text-align:center}
.ed-silhouette .ed-action,.ed-routine .ed-action,.ed-craft .ed-action{color:var(--foil);border-bottom:1px solid currentColor;padding-inline:0;background:transparent}
.ed-portrait .ed-close,.ed-method .ed-close{display:grid;grid-template-columns:1.25fr 1fr;align-items:center;gap:36px}
.ed-portrait .ed-close>div+div,.ed-method .ed-close>div+div{text-align:right}
.ed-portrait .ed-action,.ed-method .ed-action{margin-top:14px;font-size:31px;gap:22px;padding:24px}
`;
