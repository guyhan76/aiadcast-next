import type {Block, DetailPage, Fact} from './schema.ts';
import {beautyFacts, packLabel} from './beauty-direction.ts';

type Tools = {escape:(s:string)=>string; rich:(s:string)=>string; image:(id:string)=>string; effect:string};
export function beautySection(page:DetailPage,b:Block,tools:Tools):string|undefined {
  const {escape:e,rich:r,image, effect}=tools;
  const lines=(a:string[]=[])=>a.map(r).join('<br>');
  const photo=(id:string,extra='')=>{
    const im=page.images.find(p=>p.id===id&&!p.text);
    if(!im)return '';
    return '<figure class="b-image '+(im.role==='scene'?'b-photo':'b-original')+' '+extra+'">'+image(id)+'</figure>';
  };
  const label=(s?:string)=>s?'<div class="b-kicker">'+e(s)+'</div>':'';
  const title=(s?:string[])=>s?.length?'<h2>'+lines(s)+'</h2>':'';
  const body=(s?:string[])=>s?.length?'<p>'+lines(s)+'</p>':'';
  const heading=(kicker=b.eyebrow)=>label(kicker)+title(b.title);
  const point=(a:Fact,i:number)=>'<div class="b-result rise mot" style="animation-delay:'+Math.min(i*.1,1)+'s"><strong'+
    ((a.value?.length??0)>6?' class="b-long"':'')+'>'+e(a.value??'')+'</strong><span>'+e(a.label)+'</span></div>';
  const fullName=e(page.product.name);
  const campaign=page.beautyCampaign;
  const plate=(id:string)=>'<div class="b-plate">'+photo(id)+'</div>';
  switch(b.type){
    case 'hero': {
      const brand=page.product.facts.find(f=>/^(브랜드|brand)$/i.test(f.label.trim()))?.value??page.product.brandLine;
      const named=[...b.title??[],...b.lead??[]].join('').replace(/[\s*\[\]]/g,'').includes(page.product.name.replace(/\s/g,''));
      if(campaign) return '<div class="b-opening">'+(brand?label(brand):'')+
        '<h1>'+lines(b.title)+'</h1></div><div class="b-cover">'+photo(b.image,b.motion!=='none'?'b-move':'')+effect+'</div>'+
        (!named?'<div class="b-name">'+fullName+'</div>':'')+body(b.lead)+
        (b.badges?.length?'<div class="b-badges">'+b.badges.map(v=>'<span>'+e(v)+'</span>').join('')+'</div>':'');
      return (brand?'<div class="b-logo">'+e(brand)+'</div>':label(b.eyebrow))+
        '<h1>'+lines(b.title)+'</h1>'+(!named?'<div class="b-name">'+fullName+'</div>':'')+
        '<div class="b-cover">'+photo(b.image,b.motion!=='none'?'b-move':'')+effect+'</div>'+
        body(b.lead)+(b.badges?.length?'<div class="b-badges">'+b.badges.map(v=>'<span>'+e(v)+'</span>').join('')+'</div>':'');
    }
    case 'spec':{
      const rows=beautyFacts(page,b);
      if(!rows.length)return '';
      if(b.presentation==='measures'){
        const shot=page.images.find(p=>p.id===b.image&&!p.text);
        const rail=shot&&rows.length>=4?Math.min(3,Math.floor(rows.length/2)):0;
        const top=rows.length-rail*2;
        const above=rows.slice(0,top);
        const n=above.length%3===0?3:above.length===1?1:2;
        const grid=above.length?'<div class="b-numbers" style="grid-template-columns:repeat('+n+',minmax(0,1fr))">'+above.map(point).join('')+'</div>':'';
        const metrics=rail?'<div class="b-orbit '+(shot?.alt===packLabel?'b-stage':'')+'">'+
          '<div>'+rows.slice(top,top+rail).map(point).join('')+'</div>'+photo(b.image!)+'<div>'+rows.slice(top+rail).map(point).join('')+'</div></div>':
          (shot?.alt===packLabel?photo(shot.id):'');
        return heading('RESULTS')+grid+metrics;
      }
      if(b.presentation==='notes')return '<div class="b-foot">'+title(b.title)+rows.map(f=>'<p><b>'+e(f.label)+'</b> '+e(f.value!)+'</p>').join('')+'</div>';
      if(b.presentation==='formula' && campaign) return heading('THE FORMULA')+
        (b.image?plate(b.image):'')+'<div class="b-actives">'+rows.map(f=>'<div><h3>'+e(f.label)+'</h3><p>'+e(f.value!)+'</p></div>').join('')+'</div>';
      if(b.presentation==='formula')return heading('THE FORMULA')+
        '<div class="b-components">'+rows.map((f,i)=>'<div><i>'+String(i+1).padStart(2,'0')+'</i><h3>'+e(f.label)+'</h3><p>'+e(f.value!)+'</p></div>').join('')+'</div>';
      const shade=(f:Fact)=>/^#[a-f\d]{6}$/i.test(f.value??'')?'<i class="b-swatch" style="background:'+f.value+'"></i>':'';
      return heading('PRODUCT DETAILS')+'<dl>'+rows.map(f=>'<div><dt>'+e(f.label)+'</dt><dd>'+shade(f)+e(f.value!)+'</dd></div>').join('')+'</dl>';
    }
    case 'features':
      if(campaign && b.items.every(it=>page.images.find(p=>p.id===it.image)?.role!=='scene')) return heading()+
        '<div class="b-looks">'+b.items.map(it=>'<div>'+photo(it.image)+label(it.chip)+'<h3>'+r(it.title)+'</h3>'+body(it.body)+'</div>').join('')+'</div>';
      return heading()+b.items.map((it,i)=>'<article class="'+(i%2?'b-reverse':'')+'">'+photo(it.image)+
      '<div>'+label(it.chip)+'<h3>'+r(it.title)+'</h3>'+body(it.body)+'</div></article>').join('')+
      (b.icons?.length?'<div class="b-badges">'+b.icons.map(i=>'<span>'+lines(i.label)+'</span>').join('')+'</div>':'');
    case 'scenes':return heading()+b.scenes.map(it=>'<article class="b-scene"><div>'+label(it.tag)+'<h3>'+r(it.title)+'</h3>'+body([it.body])+'</div>'+
      photo(it.image,'b-move')+'</article>').join('');
    case 'empathy':
      if(campaign && b.image) return heading()+b.pains.map(p=>'<p>'+e(p.title)+'<br>'+e(p.sub)+'</p>').join('')+
        plate(b.image)+'<div class="b-response">'+lines(b.answer)+'</div>';
      return heading()+'<div class="b-pairs">'+b.pains.map(p=>'<div><h3>'+e(p.title)+'</h3>'+body([p.sub])+'</div>').join('')+'</div>'+body(b.answer);
    case 'glance':return heading()+'<div class="b-pairs">'+b.points.map(p=>'<div><h3>'+e(p.title)+'</h3>'+body(p.sub)+'</div>').join('')+'</div>';
    case 'gallery':return heading()+'<div class="b-collection">'+b.tiles.map(t=>'<div>'+photo(t.image)+'<h3>'+e(t.title)+'</h3>'+body(t.sub?[t.sub]:[])+'</div>').join('')+'</div>';
    case 'buy': {
      const o=page.product.offer;
      const original=page.images.find(p=>p.role!=='scene'&&!p.text);
      const policies=[...new Set([o.badge,o.delivery,...o.policies.map(p=>p.value?p.label+' '+p.value:null)].filter(Boolean))];
      return effect+heading('THE PRODUCT')+'<article>'+(original?photo(original.id):'')+'<div><h3>'+fullName+'</h3>'+body(b.lead)+
        (o.price!=null?'<div class="b-price">'+o.price.toLocaleString('ko-KR')+'<small>원</small></div>':'')+
        policies.map(v=>'<p>'+e(v!)+'</p>').join('')+'</div></article>'+
        (b.actionText?'<div class="b-action">'+e(b.actionText)+'</div>':'');
    }
    case 'outro':return effect+title(b.title);
    default:return undefined;
  }
}

export const beautyCss = `
.bty{--surface:#040b20;--copy:#f9faff;--hint:#bedaff;--soft:#e1ecfe;--sink:#0d1f44;--accent:#2a507c;--wash:#eef5ff}
.bty.iris{--surface:#f3edf8;--copy:#28153c;--hint:#75518a;--soft:#513668;--sink:#261234;--accent:#603b83;--wash:#faf6fc}
.bty.amber{--surface:#0d0805;--copy:#fff9eb;--hint:#e6bc7c;--soft:#f4e0c0;--sink:#311c10;--accent:#84551e;--wash:#fbf5e9}
.bty.water{--surface:#eff8ff;--copy:#101d39;--hint:#3d648b;--soft:#293f63;--sink:#0b2d52;--accent:#2d547e;--wash:#f8fcff}
.bty.satin{--surface:#fffaf7;--copy:#191417;--hint:#895438;--soft:#543c33;--sink:#251c19;--accent:#73442e;--wash:#f8ece5}
body .bty{background:var(--surface);color:var(--copy);text-align:center;overflow:hidden;padding:68px 50px;overflow-wrap:anywhere;word-break:keep-all;line-height:1.5;letter-spacing:-.035em;font-weight:400}
.bty.b-notes{padding-top:0}
.bty .b-foot{padding:32px 0 0;border-top:1px solid color-mix(in srgb,currentColor 24%,transparent);text-align:left}
.bty .b-foot h2{font-size:31px;margin:0 0 18px}
.bty .b-foot p{font-size:26px;line-height:1.55;margin:11px 0;text-wrap:pretty}
.bty .b-foot b{margin-right:8px;color:var(--copy)}
.bty h1,.bty h2,.bty h3{font-family:"Noto Serif KR","Nanum Myeongjo",Batang,"AppleMyungjo",serif;line-height:1.34;text-wrap:balance;font-weight:500;letter-spacing:-.055em}
.bty h1{font-size:66px}.bty h2{font-size:53px}.bty h3{font-size:41px}
.bty .b-logo{font:normal 65px/1.18 "Times New Roman",serif;letter-spacing:-.018em;margin-bottom:50px}
.bty .b-name{margin-top:23px;color:var(--soft);font-size:36px}
.bty .b-kicker{font:500 24px/1.4 P,Arial,sans-serif;letter-spacing:.16em;color:var(--hint);margin:0 auto 24px;text-transform:uppercase}
.bty p{font-size:32px;line-height:1.6;font-weight:400;letter-spacing:-.03em;margin:22px auto 0;max-width:742px;color:var(--soft);text-wrap:pretty}
.bty .mark,.bty em{background:transparent;color:inherit;padding:0;font-weight:600;font-style:normal}
.bty .b-image{position:relative;overflow:hidden;min-width:0}
.bty .b-image img{width:100%;height:auto;max-height:1120px;object-fit:contain}
.bty .b-original{background:#fff;display:grid;place-items:center}
.bty .b-original img{max-height:760px}
.bty .b-cover{position:relative;margin:38px -50px 0;overflow:hidden}
.bty .b-cover .b-photo,.bty .b-scene .b-photo{mask-image:linear-gradient(transparent,#000 9%,#000 88%,transparent)}
.bty .b-badges{display:flex;justify-content:center;flex-wrap:wrap;row-gap:18px;margin:32px 0 0;color:var(--hint);font-size:29px}
.bty .b-badges span{padding:0 20px;line-height:1.25}.bty .b-badges span+span{border-left:1px solid currentColor}
.bty .b-numbers{display:grid;row-gap:32px;margin:55px 0 12px}.bty .b-numbers>div+div{border-left:1px solid color-mix(in srgb,currentColor 24%,transparent)}
.bty .b-result{padding:14px 6px;display:grid;gap:10px;justify-items:center}
.bty .b-result strong{font:400 70px/1.1 "Times New Roman","Noto Serif KR",serif;letter-spacing:-.04em;overflow-wrap:anywhere;max-width:100%}
.bty .b-result strong.b-long{font-size:47px}
.bty .b-result span{font-size:30px;line-height:1.38;color:var(--soft);text-wrap:balance}
.bty .b-orbit{isolation:isolate;display:grid;grid-template-columns:27% 46% 27%;align-items:center;position:relative;margin:50px -28px 0}
.bty .b-orbit>div{display:grid;gap:46px;z-index:1}
.bty .b-orbit .b-result strong{font-size:59px}.bty .b-orbit .b-long{font-size:41px}
.bty .b-orbit .b-result span{font-size:28px}.bty .b-orbit .b-result:after{content:"";height:1px;width:58px;background:currentColor;opacity:.55;margin-top:13px}
.bty .b-stage{min-height:830px}.bty .b-stage .b-image{position:absolute;inset:0;display:grid;align-items:center;mask-image:linear-gradient(transparent,#000 14%,#000 90%,transparent)}
.bty .b-stage>div:last-child{grid-column:3}
.bty .b-stage:after{content:"";position:absolute;inset:0;background:linear-gradient(to right,var(--surface),var(--surface) 16%,transparent 35%,transparent 65%,var(--surface) 84%,var(--surface))}
.bty .b-pairs,.bty .b-components,.bty .b-collection{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:34px;margin:52px auto}
.bty .b-pairs{grid-template-columns:repeat(auto-fit,minmax(205px,1fr));gap:0}
.bty .b-pairs>div{padding:6px 20px}.bty .b-pairs>div+div{border-left:1px solid color-mix(in srgb,currentColor 30%,transparent)}
.bty .b-pairs h3,.bty .b-collection h3,.bty .b-components h3{font-size:35px}
.bty .b-pairs p,.bty .b-components p,.bty .b-collection p{font-size:29px;line-height:1.45;margin-top:15px}
.bty .b-components{gap:1px;background:color-mix(in srgb,currentColor 22%,transparent);margin-bottom:0}
.bty .b-components>div{padding:42px 21px;background:var(--surface)}
.bty .b-components i{display:block;font:italic 43px Georgia,serif;color:var(--hint);margin-bottom:22px}
.bty .b-components>div:last-child:nth-child(odd){grid-column:1/-1}
.bty .b-collection .b-image{margin-bottom:18px}
.bty article{display:flex;align-items:center;gap:37px;margin:62px 0 0}
.bty article>*{flex:1;min-width:0}.bty article>div{text-align:left}
.bty article.b-reverse{flex-direction:row-reverse}.bty article:has(.b-photo){display:block}
.bty article:has(.b-photo)>div{text-align:center}
.bty article .b-photo{margin:38px -50px 39px}
.bty article.b-scene{display:block;margin:78px 0 0}.bty .b-scene>div{text-align:center}
.bty article.b-scene h3{font-size:49px}
.bty .b-scene .b-photo{margin:44px -50px 0}
.bty .b-move img{animation:bPush 7s ease-in-out alternate infinite}
@keyframes bPush{from{transform:scale(1)}to{transform:scale(1.045)}}
.bty.b-iris-contrast,.bty.b-satin-contrast{--surface:var(--sink);--copy:white;--soft:#f9eefc;--hint:#dec4de}
body .bty.b-details,body .bty.b-buy{--surface:#fff;--copy:#151922;--hint:var(--accent);--soft:#344056}
.bty dl{margin:48px 0 0;text-align:left;font-size:29px}
.bty dl div{display:grid;grid-template-columns:minmax(0,28%) minmax(0,1fr);gap:30px;border-top:1px solid #d3d8df;padding:26px 0}
.bty dt{color:var(--hint)}.bty dd{color:var(--copy)}.bty .b-swatch{display:inline-block;width:1.1em;height:1.1em;border-radius:50%;vertical-align:middle;border:1px solid #aaa7;margin-right:18px}
.bty .b-price{font:400 67px/1.28 "Times New Roman",serif;margin-top:32px}.bty .b-price small{font-size:35px;margin-left:6px}
.bty.b-outro{padding-block:98px}
.bty .b-opening .b-kicker{font:400 42px/1.18 "Times New Roman",serif;letter-spacing:.07em;color:var(--copy);margin-bottom:36px}
.bty .b-opening+.b-cover{margin-top:18px}
.bty .b-plate{margin:36px -50px 28px}
.bty .b-plate .b-photo{mask-image:linear-gradient(transparent,#000 9%,#000 91%,transparent)}
.bty .b-response{font:500 42px/1.46 "Noto Serif KR",serif;color:var(--copy);text-wrap:balance;letter-spacing:-.04em}
.bty .b-actives,.bty .b-looks{display:grid;gap:40px 24px;margin-top:44px;grid-template-columns:repeat(2,minmax(0,1fr))}
.bty .b-actives>div{padding:24px 6px 0;border-top:1px solid color-mix(in srgb,currentColor 26%,transparent)}
.bty :is(.b-looks,.b-actives)>div:last-child:nth-child(odd){grid-column:1/-1}
.bty :is(.b-looks,.b-actives) h3{font-size:35px;text-wrap:balance}
.bty :is(.b-looks,.b-actives) p{font-size:29px;line-height:1.45;margin:14px auto 0}
.bty .b-looks .b-image{margin-bottom:26px}
.bty .b-looks .b-original{aspect-ratio:1;align-items:stretch}
.bty .b-looks .b-original img{height:100%;width:100%;min-height:0}
.bty .b-action{border-block:1px solid var(--accent);color:var(--accent);padding:26px 8px;margin-top:52px;font-size:38px;font-weight:600;letter-spacing:-.04em}
`;
