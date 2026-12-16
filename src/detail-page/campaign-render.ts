import {publicationSection} from './publication-render.ts';
import type {Block,DetailPage} from './schema.ts';
import {seriesSection,seriesCss} from './series-render.ts';
import {looks,palettes} from './campaign.ts';
import {editionCss,editionSection,type CampaignTools} from './edition-render.ts';
export function campaignClass(page:DetailPage) {
  const look=page.campaign?.look;
  const tone=page.campaign?.palette;
  return 'folio '+(look && looks.includes(look) ? 'folio-'+look : 'folio-daylight')+
    (tone && palettes.includes(tone) ? ' tone-'+tone : '');
}
export function campaignSection(page:DetailPage,b:Block,tools:CampaignTools) {
  if(page.campaign?.publication){
    const section=publicationSection(page,b,tools);
    if(section!==undefined)return section;
  }
  if(page.campaign?.frames) {
    const series=seriesSection(page,b,tools);
    if(series!==undefined)return series;
  }
  if(page.campaign?.edition) {
    const view=editionSection(page,b,tools);
    if(view!==undefined) return view;
  }
  const {escape:e,rich:r,image,effect}=tools;
  const {product:p}=page;
  const brand=p.brandLine?'<div class="folio-mark">'+e(p.brandLine)+'</div>':'';
  const lines=(s?:string[])=>s?.map(r).join('<br>')??'';
  const paragraph=(s?:string[])=>s?.length?'<p>'+lines(s)+'</p>':'';
  const title=lines(b.title);
  const photo=(id?:string,fx='')=>id?'<figure>'+image(id)+fx+'</figure>':'';
  const caption=(t:string,s:string[],id?:string)=>{
    const n=page.images.findIndex(p=>p.id===id);
    const role=page.campaign?.roles[n];
    const section=role==='finish'?'coda':role==='detail'?'macro':role==='alternate'?'inset':role==='context'?'context':'full';
    return '<div class="folio-'+section+'">'+photo(id)+'<div class="folio-copy">'+
      '<i aria-hidden="true">'+String(n).padStart(2,'0')+'</i><h2>'+t+'</h2>'+paragraph(s)+'</div></div>';
  };
  switch(b.type) {
    case 'hero':return '<div class="folio-head">'+brand+'<div class="folio-name">'+e(p.name)+'</div>'+
      '<div class="folio-hook"><h1>'+title+'</h1>'+paragraph(b.lead)+'</div></div>'+photo(b.image,effect);
    case 'features':return b.items.map(v=>caption(r(v.title),v.body,v.image)).join('');
    case 'empathy':return caption(title,b.answer,b.image);
    case 'spec':return '<div class="folio-spec"><h2>'+title+'</h2><dl>'+
      p.facts.filter(f=>f.value && f.showInSpec!==false && (!b.keys || b.keys.includes(f.key)))
        .map(f=>'<div><dt>'+e(f.label)+'</dt><dd>'+e(f.value!)+'</dd></div>').join('')+'</dl></div>';
    case 'buy':{
      const o=p.offer,policies=[...new Set([o.delivery,o.badge,...o.policies.map(v=>v.value && v.label+' '+v.value)].filter(Boolean))];
      return '<div class="folio-end">'+effect+brand+'<h2>'+title+'</h2>'+paragraph(b.lead)+
        '<div class="folio-name">'+e(p.name)+'</div>'+policies.map(v=>'<p>'+e(v!)+'</p>').join('')+
        (o.price!=null?'<strong>'+o.price.toLocaleString('ko-KR')+'원</strong>':'')+
        (b.actionText?'<div class="folio-action">'+e(b.actionText)+'<span aria-hidden="true">↗</span></div>':'')+'</div>';
    }
  }
}

// No image is stretched or cropped to fit a predetermined hole. Keep room
// for edits and variable aspect ratios in both the web view and the export.
export const campaignCss=`
.folio{--paper:#f4f3ec;--dark:#182e27;--foil:#c5dfac;--display:inherit;background:var(--paper);color:var(--dark);text-align:center;word-break:keep-all;overflow-wrap:anywhere}
.folio-atelier{--paper:#f7f3eb;--dark:#221b17;--foil:#e1c495;--display:Georgia,"Times New Roman",serif}
.folio-performance{--paper:#f4f5f7;--dark:#101114;--foil:#ff7037;--display:"Arial Black",Arial,sans-serif}
.folio-ritual{--paper:#eff4ff;--dark:#081935;--foil:#c2dcff;--display:Georgia,"Times New Roman",serif}
.folio figure{position:relative;overflow:hidden;margin:0}
body:not(.static) .folio[data-motion] .folio-head+figure img{animation:folioPush 6s ease-in-out infinite}
body:not(.static) .folio.mo:not(.run) .folio-head+figure img{animation-play-state:paused}
@keyframes folioPush{0%,100%{transform:scale(1)}50%{transform:scale(1.06)}}
.folio figure img{width:100%;height:auto;display:block}
.folio .folio-head,.folio .folio-end,.folio .folio-macro{background:var(--dark);color:var(--paper)}
.folio .folio-head{padding:48px 50px 45px}
.folio .folio-mark{font-family:var(--display);font-size:69px;letter-spacing:.1em;line-height:1.12;text-wrap:balance}
.folio .folio-name{font-size:35px;letter-spacing:-.02em;font-weight:500;line-height:1.38}
.folio .folio-mark+.folio-name{font-size:28px;letter-spacing:.09em;margin-top:20px;color:var(--foil)}
.folio .folio-hook{padding:25px 0 0}
.folio h1,.folio h2{font-size:52px;line-height:1.32;letter-spacing:-.045em;font-weight:650;margin:0;color:inherit;text-wrap:balance}
.folio h1{font-size:59px}
.folio p{font-size:32px;line-height:1.56;letter-spacing:-.025em;font-weight:400;margin:17px 0 0;text-wrap:balance;color:inherit}
.folio .folio-copy{padding:51px 64px 65px;text-align:left}
.folio-copy i{font-size:26px;font-family:var(--display);font-style:normal;display:flex;align-items:center;gap:20px;margin-bottom:17px;letter-spacing:3px}
.folio-copy i:after{content:"";height:1px;width:83px;background:currentColor}
.folio-macro i,.folio-end .folio-mark{color:var(--foil)}
.folio-inset,.folio-macro{display:flex;flex-direction:column}
.folio-inset figure{margin:0 68px}
.folio-inset .folio-copy{text-align:right}
.folio-inset i{justify-content:flex-end;flex-direction:row-reverse}
.folio-macro .folio-copy{order:-1}
.folio-coda{background:var(--dark);color:var(--paper)}
.folio-coda .folio-copy{text-align:center;padding-bottom:0}
.folio-coda i{color:var(--foil)}
.folio-context{display:flex;flex-direction:column;background:var(--dark);color:var(--paper);padding:54px 52px}
.folio-context .folio-copy{order:-1;padding:0 0 38px}
.folio-context i{display:none}
.folio-context h2{color:var(--foil)}
.folio-atelier .folio-copy h2{font-weight:550}
.folio-atelier .folio-end .folio-action{border:1px solid var(--foil);padding:22px 46px}
.folio-atelier .folio-head .folio-name{font-family:var(--display);letter-spacing:.055em}
.folio-atelier .folio-head h1{font-weight:500;font-size:51px}
.folio-daylight .folio-macro{background:var(--paper);color:var(--dark)}
.folio-daylight .folio-macro i{color:inherit}
.folio-daylight .folio-action{border-radius:100px;background:var(--foil);color:var(--dark);padding:22px 42px}
.folio-coda i{justify-content:center}
.folio-coda i:before{content:"";height:1px;width:83px;background:currentColor}
.folio-spec{padding:60px 68px;text-align:left;border-top:1px solid #8886}
.folio-spec h2{font-size:38px}
.folio-spec dl{margin:26px 0 0;font-size:28px;line-height:1.55}
.folio-spec dl>div{display:grid;grid-template-columns:30% 1fr;gap:20px;padding:21px 0;border-top:1px solid #8886}
.folio-spec dd{margin:0}.folio-spec dt{font-weight:650}
.folio .folio-end{padding:68px 64px 81px}
.folio-end .folio-mark{font-size:36px;margin-bottom:32px}
.folio-end .folio-name{margin-top:25px;font-size:30px}
.folio-end strong{display:block;margin-top:32px;font-size:50px}
.folio .folio-action{display:inline-flex;justify-content:space-between;align-items:center;gap:60px;border-bottom:2px solid currentColor;padding:18px 0;margin:39px auto 0;color:var(--foil);font-size:36px;font-weight:600}
.folio-performance .folio-head{text-align:left;padding:55px 48px 0}\n.folio-performance .folio-hook{margin:38px -48px 0;padding:24px 48px}
.folio-performance .folio-mark{font-style:italic;font-weight:1000;letter-spacing:-.045em;font-size:95px;line-height:1}
.folio-performance h1,.folio-performance h2{font-weight:900}
.folio-performance .folio-hook,.folio-performance .folio-action{background:var(--foil);color:var(--dark)}
.folio-performance .folio-action{padding:23px 48px;border:0}
.folio-performance .folio-inset figure{margin:0 0 0 85px}
.folio-performance .folio-end .folio-mark{font-size:42px}
.folio-ritual .folio-head,.folio-ritual .folio-end{background:radial-gradient(ellipse at bottom,#ffffff1f,transparent 80%),var(--dark)}
.folio-ritual .folio-copy{text-align:center}
.folio-ritual i{justify-content:center}
.folio-ritual i:after{display:none}
.folio-ritual i:before{display:none}
.folio-ritual .folio-inset figure{margin:0 45px}
.folio-ritual .folio-hook h1{font-weight:500;font-size:55px}
.folio-ritual .folio-copy i{display:none}
.folio-ritual .folio-full,.folio-ritual .folio-inset{background:var(--dark);color:var(--paper)}
.folio-ritual .folio-inset .folio-copy{text-align:center}
.folio-ritual .folio-copy h2{color:var(--foil)}
.tone-wine{--dark:#2a1017;--foil:#e9c6a4;--paper:#faf2e9}
.tone-gold{--dark:#120e0a;--foil:#f1cc86;--paper:#fff6e6}
.tone-ice{--dark:#102844;--foil:#b7def5;--paper:#f1faff}
.tone-lilac{--dark:#231636;--foil:#dcc2f3;--paper:#f6f0fc}
.tone-midnight{--dark:#06122b;--foil:#c0d8ff;--paper:#f5f8ff}
.tone-peach{--dark:#32201f;--foil:#facdb1;--paper:#fff8f4}
.tone-graphite{--dark:#101112;--foil:#d5d6d6;--paper:#fafafa}
.folio-ritual:is(.tone-ice,.tone-lilac,.tone-peach) :is(.folio-head,.folio-full,.folio-inset,.folio-macro,.folio-context){background:var(--paper);color:var(--dark)}
.folio-ritual:is(.tone-ice,.tone-lilac,.tone-peach) :is(.folio-head .folio-name,.folio-macro h2,.folio-full h2,.folio-inset h2,.folio-context h2){color:var(--dark)}
` + editionCss + seriesCss;
