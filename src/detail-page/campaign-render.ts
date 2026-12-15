import type {Block,DetailPage} from './schema.ts';
import {looks} from './campaign.ts';

type Tools={escape:(s:string)=>string;rich:(s:string)=>string;image:(id:string)=>string;effect:string};
export function campaignClass(page:DetailPage) {
  const look=page.campaign?.look;
  return 'folio '+(look && looks.includes(look) ? 'folio-'+look : 'folio-daylight');
}
export function campaignSection(page:DetailPage,b:Block,{escape:e,rich:r,image,effect}:Tools) {
  const {product:p}=page;
  const brand=p.brandLine?'<div class="folio-mark">'+e(p.brandLine)+'</div>':'';
  const lines=(s?:string[])=>s?.map(r).join('<br>')??'';
  const paragraph=(s?:string[])=>s?.length?'<p>'+lines(s)+'</p>':'';
  const title=lines(b.title);
  const photo=(id?:string,fx='')=>id?'<figure>'+image(id)+fx+'</figure>':'';
  const caption=(t:string,s:string[],id?:string)=>{
    const n=page.images.findIndex(p=>p.id===id);
    const last=n===page.images.length-1;
    const section=last?'coda':n===1?'macro':n%2?'inset':'full';
    return '<div class="folio-'+section+'">'+photo(id)+'<div class="folio-copy">'+
      '<i aria-hidden="true">'+String(n).padStart(2,'0')+'</i><h2>'+t+'</h2>'+paragraph(s)+'</div></div>';
  };
  switch(b.type) {
    case 'hero':return '<div class="folio-head">'+brand+'<div class="folio-name">'+e(p.name)+'</div></div>'+
      photo(b.image,effect)+'<div class="folio-hook"><h1>'+title+'</h1>'+paragraph(b.lead)+'</div>';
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
body:not(.static) .folio-head+figure img{animation:kb 9s ease-in-out infinite alternate}
.folio figure img{width:100%;height:auto;display:block}
.folio .folio-head,.folio .folio-end,.folio .folio-macro{background:var(--dark);color:var(--paper)}
.folio .folio-head{padding:67px 50px 54px}
.folio .folio-mark{font-family:var(--display);font-size:69px;letter-spacing:.1em;line-height:1.12;text-wrap:balance}
.folio .folio-name{font-size:35px;letter-spacing:-.02em;font-weight:500;line-height:1.38}
.folio .folio-mark+.folio-name{font-size:28px;letter-spacing:.09em;margin-top:20px;color:var(--foil)}
.folio .folio-hook{padding:72px 40px 76px}
.folio h1,.folio h2{font-size:52px;line-height:1.32;letter-spacing:-.045em;font-weight:650;margin:0;color:inherit;text-wrap:balance}
.folio h1{font-size:68px}
.folio p{font-size:32px;line-height:1.56;letter-spacing:-.025em;font-weight:400;margin:17px 0 0;text-wrap:balance;color:inherit}
.folio .folio-copy{padding:53px 68px 74px;text-align:left}
.folio-copy i{font-size:26px;font-family:var(--display);font-style:normal;display:flex;align-items:center;gap:20px;margin-bottom:17px;letter-spacing:3px}
.folio-copy i:after{content:"";height:1px;width:83px;background:currentColor}
.folio-macro i,.folio-end .folio-mark{color:var(--foil)}
.folio-inset,.folio-macro{display:flex;flex-direction:column}
.folio-inset figure{margin:0 68px}
.folio-inset .folio-copy{text-align:right}
.folio-inset i{justify-content:flex-end;flex-direction:row-reverse}
.folio-macro .folio-copy{order:-1}
.folio-coda .folio-copy{text-align:center}
.folio-coda i{justify-content:center}
.folio-coda i:before{content:"";height:1px;width:83px;background:currentColor}
.folio-spec{padding:60px 68px;text-align:left;border-top:1px solid #8886}
.folio-spec h2{font-size:38px}
.folio-spec dl{margin:26px 0 0;font-size:28px;line-height:1.55}
.folio-spec dl>div{display:grid;grid-template-columns:30% 1fr;gap:20px;padding:21px 0;border-top:1px solid #8886}
.folio-spec dd{margin:0}.folio-spec dt{font-weight:650}
.folio .folio-end{padding:92px 64px}
.folio-end .folio-mark{font-size:36px;margin-bottom:32px}
.folio-end .folio-name{margin-top:25px;font-size:30px}
.folio-end strong{display:block;margin-top:32px;font-size:50px}
.folio .folio-action{display:inline-flex;justify-content:space-between;align-items:center;gap:60px;border-bottom:2px solid currentColor;padding:18px 0;margin:39px auto 0;color:var(--foil);font-size:36px;font-weight:600}
.folio-performance .folio-head,.folio-performance .folio-hook{text-align:left;padding:51px 48px}
.folio-performance .folio-mark{font-style:italic;font-weight:1000;letter-spacing:-.045em;font-size:95px;line-height:1}
.folio-performance h1,.folio-performance h2{font-weight:900}
.folio-performance .folio-hook,.folio-performance .folio-action{background:var(--foil);color:var(--dark)}
.folio-performance .folio-action{padding:23px 48px;border:0}
.folio-performance .folio-inset figure{margin:0 0 0 85px}
.folio-performance .folio-end .folio-mark{font-size:42px}
.folio-ritual .folio-head,.folio-ritual .folio-end{background:radial-gradient(ellipse at bottom,#204679,var(--dark) 80%)}
.folio-ritual .folio-copy{text-align:center}
.folio-ritual i{justify-content:center}
.folio-ritual i:after{display:none}
.folio-ritual i:before{display:none}
.folio-ritual .folio-inset figure{margin:0 45px}
.folio-ritual .folio-hook{background:linear-gradient(white,var(--paper))}
`;
