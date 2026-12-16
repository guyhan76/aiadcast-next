import type {Block,DetailPage,Fact} from './schema.ts';
import type {CampaignTools} from './edition-render.ts';
import {finishes,panelsFor,subjects,type Subject,type Layout} from './publication.ts';

const titleFor:Record<Subject,string>={
  promise:'',width:'FIELD OF VIEW',curve:'CURVE',refresh:'MOTION',split:'MULTITASKING',colour:'COLOUR',ports:'CONNECTIONS',
  texture:'THE TEXTURE',formula:'THE FORMULA',results:'THE RESULTS',shade:'SHADES',construction:'CONSTRUCTION',stride:'IN STRIDE',
  fit:'FIT CHECK',scene:'',usage:'IN USE',finish:'',
};

export function publicationSection(page:DetailPage,b:Block,{escape:e,rich:r,image}:CampaignTools){
  const pub=page.campaign?.publication;
  const frames=page.campaign?.frames;
  if(!pub || pub.version!==1 || !finishes.includes(pub.finish) || !['beauty','display','running','general'].includes(pub.family) ||
      !Array.isArray(pub.topics) || pub.topics.length!==page.images.length || pub.topics.some(t=>!subjects.includes(t)) ||
      frames?.length!==pub.topics.length || !frames.every(f=>f && ['ink','paper'].includes(f.tone)) || b.detailFocus)return;
  const {panels,remaining}=panelsFor(page,pub);
  const p=page.product;
  const name=p.brandLine && p.name.toLowerCase().startsWith(p.brandLine.toLowerCase()+' ')?p.name.slice(p.brandLine.length).trim():p.name;
  const brand=p.brandLine?'<div class="pub-brand">'+e(p.brandLine)+'</div>':'';
  const mast='<header>'+brand+(name && name!==p.brandLine?'<div class="pub-name">'+e(name)+'</div>':'')+'</header>';
  const html=(lines?:string[])=>lines?.map(r).join('<br>')??'';
  const para=(lines?:string[])=>lines?.length?'<p>'+html(lines)+'</p>':'';
  const group=(rows:Fact[],style:string)=>rows.length?'<dl class="pub-'+style+'">'+rows.map(f=>
    '<div><dt>'+e(f.label)+'</dt><dd>'+e(f.value!)+'</dd></div>').join('')+'</dl>':'';
  const sheet=(i:number,cls:string,content:string)=>{
    const tone=frames[i]?.tone==='paper'?'paper':'ink';
    return '<div class="pub pub-'+pub.family+' pub-'+pub.finish+' pub-'+tone+' '+cls+'" data-topic="'+
      (panels[i]?.topic??'finish')+'">'+content+'</div>';
  };
  const end=panels.length-1;
  if(b.type==='spec'){
    if(!remaining.length)return '';
    return sheet(end,'pub-info','<h2>'+html(b.title)+'</h2>'+group(remaining,'list'));
  }
  if(b.type==='buy'){
    const o=p.offer,details=[...new Set([o.delivery,o.badge,...o.policies.map(v=>v.value && v.label+' '+v.value)].filter(Boolean))];
    return sheet(end,'pub-buy',mast+'<h2>'+html(b.title)+'</h2>'+para(b.lead)+
      (o.price!=null?'<strong>'+o.price.toLocaleString('ko-KR')+'원</strong>':'')+details.map(t=>'<p>'+e(t!)+'</p>').join('')+
      (b.actionText?'<div class="pub-action">'+e(b.actionText)+'<span>↗</span></div>':''));
  }
  const scene=(id:string|undefined,title:string,body:string[])=>{
    const i=page.images.findIndex(im=>im.id===id);
    if(i<0||!id)return '';
    const {topic,layout,rows,notes}=panels[i];
    const manual=b.photoLayout;
    const form:Layout=manual==='full'||manual==='inset'?'field':manual==='left'?'rail':manual==='right'?'reverse':layout;
    const edge=!b.photoEdits && !manual && ['top','bottom'].includes(frames[i].edge)?frames[i].edge:'none';
    const picture='<figure class="pub-edge-'+edge+'">'+image(id)+'</figure>';
    const tag=titleFor[topic]?'<div class="pub-tag">'+titleFor[topic]+'</div>':'';
    const heading=tag+'<h2>'+title+'</h2>';
    const desc=para(body);
    const val=rows[0];
    const stats=(list:Fact[])=>group(list,list.length<=3 && list.every(f=>f.value!.length<=13 && f.label.length<=11)?'stats':'list');
    let extra=stats(rows);
    let visual=picture;
    let top=heading+desc;
    if(b.type==='hero'){
      const hook=title.replace(/^([^<]+)<br>([^<]+)$/,'$1<br><span>$2</span>');
      const hero='<div class="pub-hook"><h1>'+hook+'</h1>'+desc+'</div>';
      const after=pub.family==='beauty' || pub.family==='running';
      return sheet(i,'pub-lead',mast+(after?picture+hero:hero+picture)+extra);
    }
    if(topic==='curve' && val && form==='field' && /^\d{3,4}R$/i.test(val.value!)){
      top=heading;
      extra='<div class="pub-curve"><b>'+e(val.value!)+'</b><span>'+e(val.label)+'</span></div>'+desc+stats(rows.slice(1));
    }else if(form==='numeral' && val){
      top=heading+'<div class="pub-number"><span>'+e(val.label)+'</span><b'+(val.value!.length>7?' class="pub-long"':'')+'>'+e(val.value!)+'</b></div>';
      extra=desc+stats(rows.slice(1));
    }else if(form==='spread' && val){
      visual=picture+'<div class="pub-range" data-diagram="range"><span>16:9</span></div>';
      extra='<div class="pub-compare"><span>같은 높이에서 본 화면 비율</span><b>'+e(val.value!)+'</b></div>'+stats(rows.slice(1));
    }else if(form==='pair'){
      visual=picture+'<div class="pub-pairing" data-diagram="pair"><span>입력 1</span><span>입력 2</span></div>';
    }else if(form==='index'){
      extra=group(rows,topic==='formula'?'ingredients':'components');
    }else if(form==='orbit'){
      visual='<div class="pub-orbits">'+group(rows.slice(0,Math.ceil(rows.length/2)),'orbit')+picture+
        group(rows.slice(Math.ceil(rows.length/2)),'orbit')+'</div>';
      extra='';
    }else if(form==='reverse' && pub.family==='display'){
      top='';extra='<div class="pub-caption">'+heading+desc+'</div>'+extra;
    }
    const split=(form==='rail'||form==='reverse') && (pub.family!=='display'||manual==='left'||manual==='right');
    const copy='<div class="pub-copy">'+(split?top.replaceAll('<br>',' '):top)+'</div>';
    const block=split?'<div class="pub-side">'+visual+copy+'</div>':(top?copy:'')+visual;
    return sheet(i,'pub-form-'+form+(manual==='inset'?' pub-inset':''),block+extra+group(notes,'notes'));
  }
  if(b.type==='hero')return scene(b.image,html(b.title),b.lead??[]);
  if(b.type==='features')return b.items.map(item=>scene(item.image,r(item.title),item.body)).join('');
  if(b.type==='empathy')return scene(b.image,html(b.title),b.answer);
}

// All lengths are for the shared 860px print surface. Figures retain their
// intrinsic ratio. Blend only a background edge cleared by both reviews.
export const publicationCss=`
.pub{--night:#141714;--day:#f6f5ef;--spark:#efdbaf;--pen:#60482d;--display-type:Metric,P,sans-serif;--accent:var(--spark);--bg:var(--night);--fg:#fafafa;--stroke:rgba(246,246,246,.27);color:var(--fg);background:var(--bg);text-align:left;display:flow-root;overflow-wrap:anywhere;font-size:32px;letter-spacing:-.036em;line-height:1.45}
.pub-paper{--bg:var(--day);--fg:var(--night);--accent:var(--pen);--stroke:rgba(17,19,24,.23)}
.pub-carbon{--night:#060607;--day:#f4f3ef;--spark:#ff673b;--pen:#ad3817}
.pub-ice{--night:#061929;--day:#eff7fa;--spark:#99e1ff;--pen:#125477}
.pub-track{--night:#0b0a0a;--day:#f7f6f2;--spark:#ff5339;--pen:#b32712}
.pub-forest{--night:#102a21;--day:#f4f1e6;--spark:#ceebaa;--pen:#37613b}
.pub-navy{--night:#030e25;--day:#f0f5fc;--spark:#bccfff;--pen:#2f4a83}
.pub-champagne{--night:#110a06;--day:#fbf4e9;--spark:#f4d095;--pen:#795224}
.pub-orchid{--night:#170d27;--day:#f4eff9;--spark:#dcc4ff;--pen:#644584}
.pub-shell{--night:#211713;--day:#fcf2eb;--spark:#f1cfb5;--pen:#79452f}
.pub header{display:flex;align-items:baseline;justify-content:space-between;gap:26px;padding:54px 54px 0;font:800 32px/1.25 var(--display-type)}
.pub header>*{min-width:0}
.pub-brand{letter-spacing:.055em;text-transform:uppercase}
.pub-brand+.pub-name{font-size:28px;font-weight:600;letter-spacing:.01em;text-align:right}
.pub-display h1 span,.pub-running h1 span{color:var(--accent)}
.pub .pub-hook{padding:46px 54px 43px;text-align:center}
.pub h1,.pub h2{font-size:60px;font-weight:800;line-height:1.19;letter-spacing:-.052em;text-wrap:balance}
.pub h1{font-size:78px;font-weight:900}
.pub p{font-size:34px;font-weight:400;line-height:1.47;margin:24px 0 0;letter-spacing:-.034em;opacity:.9}
.pub-copy,.pub-caption{padding:72px 54px 48px}
.pub-caption{padding-top:42px}
.pub-tag{font:800 23px/1.2 Metric,sans-serif;letter-spacing:.12em;color:var(--accent);margin-bottom:22px}
.pub-running .pub-tag:before,.pub-display .pub-tag:before{content:"";display:inline-block;width:6px;height:18px;margin-right:34px;background:currentColor;box-shadow:10px 0 currentColor,20px 0 currentColor;transform:skewX(-20deg)}
.pub figure{background:var(--bg);align-self:center}
.pub-edge-top img{mask-image:linear-gradient(transparent,#000 15%)}
.pub-edge-bottom img{mask-image:linear-gradient(#000 85%,transparent)}
.pub-inset figure{margin:0 54px 52px}
.pub-side{display:flex;align-items:center;padding:48px 0}
.pub-side figure{width:52%;flex:none}
.pub-side .pub-copy{padding:24px 32px;min-width:0;text-align:left}
.pub-form-reverse .pub-side{flex-direction:row-reverse}
.pub-side h2{font-size:48px}
.pub-side p{font-size:31px}
.pub dl{margin:0 54px;padding:38px 0 54px}
.pub dl>div{min-width:0}
.pub dt{font-size:28px;opacity:.81;font-weight:500}
.pub dd{font-weight:700}
.pub-stats,.pub-ingredients{display:grid;grid-auto-columns:1fr;grid-auto-flow:column;text-align:center}
.pub-stats>div{display:flex;flex-direction:column-reverse;justify-content:flex-end;gap:8px;padding:0 14px}
.pub-stats>div+div{border-left:1px solid var(--stroke)}
.pub-stats dd{font:800 47px/1.17 var(--display-type);letter-spacing:-.045em}
.pub .pub-list>div,.pub-components>div{display:grid;grid-template-columns:31% 1fr;gap:24px;padding:23px 0;border-top:1px solid var(--stroke);align-items:baseline;text-align:left}
.pub .pub-list dd{text-align:right;font-size:31px}
.pub .pub-components{counter-reset:material}
.pub-components>div{grid-template-columns:54px 24% 1fr;counter-increment:material}
.pub-components>div:before{content:counter(material,decimal-leading-zero);font:800 29px Metric,sans-serif;color:var(--accent)}
.pub-components dd{font-weight:500;font-size:31px}
.pub .pub-ingredients{grid-template-columns:1fr 1fr;grid-auto-flow:row;gap:32px}
.pub-ingredients>div{padding:30px 0;border-top:1px solid var(--stroke)}
.pub-ingredients dt{color:var(--accent);margin-bottom:8px}
.pub-ingredients>div:only-child{grid-column:1/-1}
.pub-number{margin-top:34px;display:flex;flex-direction:column;gap:4px;align-items:center}
.pub-number span{font-weight:600;font-size:28px}
.pub-number b,.pub-compare b,.pub-running.pub-lead .pub-name{font:italic 700 156px/.99 Racing,Metric,P,sans-serif;color:var(--accent);letter-spacing:-.025em;text-align:center;max-width:100%}
.pub-number .pub-long{font-size:96px}
.pub-curve{text-align:center;padding:18px 54px 0}
.pub-curve b{font:700 84px/1 Metric,P,sans-serif;letter-spacing:-.065em}
.pub-curve span{margin-left:22px;color:var(--accent);font-weight:700}
.pub-form-numeral>p,.pub-curve+p{padding:16px 54px 46px;text-align:center}
.pub-form-numeral>p:has(+dl),.pub-curve+p:has(+dl){padding-bottom:10px}
.pub[data-topic=curve] .pub-copy{text-align:center}
.pub[data-topic=curve] .pub-stats:has(>div:only-child) div{flex-direction:row;gap:24px;align-items:baseline;justify-content:center}
.pub-form-numeral .pub-copy,.pub-form-close{text-align:center}
.pub-range,.pub-pairing{margin:35px 54px 0;border:3px solid var(--accent);display:flex;justify-content:center;font:700 33px/1.2 Metric,P,sans-serif}
.pub-range span,.pub-pairing span{width:50%;text-align:center;padding:22px 0}
.pub-range span{border-inline:2px dashed currentColor}
.pub-pairing span+span{border-left:2px solid var(--accent)}
.pub-compare{display:flex;justify-content:space-between;align-items:center;margin:20px 54px 54px;font-size:28px}
.pub-compare b{font-size:74px}
.pub-running.pub-lead header{display:block;padding-bottom:32px}
.pub-running.pub-lead .pub-name{font-size:98px;text-align:left;margin-top:14px;text-transform:uppercase}
.pub-running.pub-lead .pub-hook{text-align:left}
.pub-beauty{text-align:center;--display-type:Georgia,"Times New Roman",P,serif}
.pub-beauty header{display:block;padding-bottom:36px}
.pub-beauty .pub-brand{font:400 68px/1.15 var(--display-type);letter-spacing:.06em}
.pub-beauty .pub-name{font-weight:500;font-size:34px;letter-spacing:.03em;text-align:center;margin-top:14px}
.pub-beauty h1,.pub-beauty h2{font-weight:700;letter-spacing:-.038em;font-size:54px;line-height:1.32}
.pub-beauty h1{font-size:62px}
.pub-beauty.pub-lead .pub-edge-bottom+.pub-hook{padding-top:20px}
.pub-beauty .pub-side .pub-copy{padding:22px 34px}
.pub-beauty .pub-side h2{font-size:46px}
.pub-beauty .pub-side .pub-tag{font-size:22px;letter-spacing:.12em}
.pub-beauty .pub-hook,.pub-beauty .pub-copy{padding:68px 62px}
.pub-beauty .pub-tag{font-family:var(--display-type);font-weight:400;letter-spacing:.2em}
.pub-orbits{display:grid;grid-template-columns:1fr 42% 1fr;align-items:center;gap:12px;padding:4px 26px 32px}
.pub-orbits .pub-orbit{margin:0;padding:0;display:grid;gap:42px}
.pub-orbit>div{display:flex;flex-direction:column-reverse}
.pub-orbit dd{font:400 48px/1.24 var(--display-type);color:var(--accent)}
.pub .pub-notes{font-size:24px;padding:25px 0 55px;border-top:1px solid var(--stroke);opacity:.85;text-align:left}
.pub-notes dt,.pub-notes dd{font-size:inherit;display:inline;margin-right:15px;font-weight:400}
.pub-info{padding-top:60px}
.pub-info h2{font-size:46px;text-align:left;margin:0 54px}
.pub-buy{text-align:center;padding:20px 54px 74px}
.pub-buy header{padding:42px 0;margin-bottom:40px;border-bottom:1px solid var(--stroke)}
.pub-buy strong{font:800 54px/1.28 Metric,P,sans-serif;display:block;margin-top:42px}
.pub-action{display:flex;align-items:center;justify-content:space-between;background:var(--accent);color:var(--night);padding:26px 38px;margin-top:44px;font-weight:800;font-size:36px}
.pub-paper .pub-action{color:#fff}
.pub-action span{font-size:44px}
`;
