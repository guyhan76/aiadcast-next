import type {Block, DetailPage, Fact} from './schema.ts';

type Tools={escape:(s:string)=>string;rich:(s:string)=>string;image:(id:string)=>string;effect:string};

// Live preview and JPEG export use the same text and the same original files.
// No fixed anchor coordinates over an unknown product photograph.
export function productSection(page:DetailPage,b:Block,{escape:e,rich:r,image,effect}:Tools):string|undefined {
  const lines=(s?:string[])=>s?.map(r).join('<br>')??'';
  const body=(s?:string[])=>s?.length?'<p>'+lines(s)+'</p>':'';
  const cap=(s?:string)=>s?'<div class="pr-cap">'+e(s)+'</div>':'';
  const header=(label?:string)=>cap(b.eyebrow||label)+(b.title?.length?'<h2>'+lines(b.title)+'</h2>':'');
  const photo=(id?:string,motion=false)=>{
    const im=page.images.find(p=>p.id===id&&!p.text);
    return im?'<figure class="'+(im.role==='scene'?'pr-scene':'pr-original')+(motion?' pr-move':'')+'">'+image(im.id)+(motion?effect:'')+'</figure>':'';
  };
  const num=(i:number)=>'<i>'+String(i+1).padStart(2,'0')+'</i>';
  const name=e(page.product.name);
  const row=(f:Fact)=>'<div><dt>'+e(f.label)+'</dt><dd>'+e(f.value??'')+'</dd></div>';
  switch(b.type){
    case 'hero': {
      const brand=page.product.brandLine||page.product.facts.find(f=>f.showInSpec!==false && /^(브랜드|brand)$/i.test(f.label))?.value;
      const large=/^[A-Za-z0-9 .-]{1,22}$/.test(page.product.name);
      const display=large ? name.replace(/(\d+)$/, '<span>$1</span>') : name;
      return '<div class="pr-top">'+cap(brand||b.eyebrow||undefined)+
        '<div class="pr-name'+(large?' pr-display':'')+'">'+display+'</div></div>'+
        photo(b.image,b.motion!=='none')+'<div class="pr-hook"><h1>'+lines(b.title)+'</h1>'+body(b.lead)+
        (b.badges?.length?'<p>'+b.badges.map(e).join(' · ')+'</p>':'')+'</div>';
    }
    case 'glance':
      return header()+'<div class="pr-summary">'+b.points.map((v,i)=>'<div>'+num(i)+'<h3>'+r(v.title)+'</h3>'+body(v.sub)+'</div>').join('')+'</div>';
    case 'empathy':
      return header()+photo(b.image)+'<div class="pr-answer">'+lines(b.answer)+'</div>';
    case 'features':
      return header()+b.items.map(it=>'<article>'+photo(it.image)+'<div class="pr-copy">'+
        '<h3>'+r(it.title)+'</h3>'+body(it.body)+'</div></article>').join('');
    case 'scenes':
      return header()+b.scenes.map(it=>'<article>'+photo(it.image,true)+'<div class="pr-copy">'+cap(it.tag)+'<h3>'+r(it.title)+'</h3>'+body([it.body])+'</div></article>').join('');
    case 'gallery':
      return header()+'<div class="pr-gallery">'+b.tiles.map(t=>'<div>'+photo(t.image)+'<h3>'+r(t.title)+'</h3>'+body(t.sub?[t.sub]:[])+'</div>').join('')+'</div>';
    case 'spec': {
      const rows=page.product.facts.filter(f=>f.showInSpec!==false && f.value && (!b.keys || b.keys.includes(f.key)));
      if(!rows.length)return '';
      if(b.id==='product-heights'){
        const mm=rows.map(f=>/^(\d+(?:\.\d+)?)\s*mm$/i.exec(f.value!.trim())?.[1]).map(Number);
        const max=Math.max(...mm);
        if(rows.length===2 && mm.every(v=>Number.isFinite(v) && v>0))return header()+'<div class="pr-measure">'+rows.map((f,i)=>
          '<div><b>'+e(f.label)+'</b><span><i style="width:'+100*mm[i]/max+'%"></i></span><strong>'+e(f.value!)+'</strong></div>').join('')+'</div>';
      }
      if(b.id==='product-highlights')return '<div class="pr-rail">'+header()+'<div class="pr-summary">'+rows.map(f=>
        '<div><strong class="'+(f.value!.length>7?'pr-long':'')+'">'+e(f.value!)+'</strong><p>'+e(f.label)+'</p></div>').join('')+'</div></div>';
      if(b.id==='product-parts')return header()+'<ol>'+rows.map((f,i)=>'<li>'+num(i)+'<b>'+e(f.label)+'</b><span>'+e(f.value!)+'</span></li>').join('')+'</ol>';
      return header()+'<dl>'+rows.map(row).join('')+'</dl>';
    }
    case 'buy': {
      const offer=page.product.offer;
      const policies=[...new Set([offer.delivery,offer.badge,...offer.policies.map(p=>p.value?p.label+' '+p.value:'')].filter(Boolean))];
      const facts=b.facts?page.product.facts.filter(f=>f.value && f.showInSpec!==false):[];
      return effect+photo(b.image)+header()+'<div class="pr-product">'+name+'</div>'+
        (facts.length?'<dl>'+facts.map(row).join('')+'</dl>':'')+
        policies.map(v=>'<p>'+e(v!)+'</p>').join('')+
        (offer.price==null?'':'<div class="pr-price">'+offer.price.toLocaleString('ko-KR')+'<small>원</small></div>')+
        (b.actionText?'<div class="pr-action">'+e(b.actionText)+'<span aria-hidden="true">→</span></div>':'');
    }
    default:return undefined;
  }
}

export const productCss = `
.prd{--pr-bg:#101819;--pr-signal:#9de6ce;--pr-deep:#14563d;--pr-paper:#f5f7f6;--pr-line:#cad0d1;
  font-size:33px;line-height:1.45;letter-spacing:-.04em;overflow-wrap:anywhere;word-break:keep-all;
  color:#15181c;background:var(--pr-paper);padding:58px 52px;overflow:hidden}
.prd-sports{--pr-bg:#08090b;--pr-signal:#ff4c32;--pr-deep:#bb2a14;--pr-paper:#f7f7f6}
.prd-tech{--pr-bg:#0b1223;--pr-signal:#80dcff;--pr-deep:#175d87;--pr-paper:#f2f6fa}
.prd-food{--pr-bg:#251b16;--pr-signal:#ffc386;--pr-deep:#a53b12;--pr-paper:#fdf9f1}
.prd-fashion{--pr-bg:#161419;--pr-signal:#e9cba6;--pr-deep:#755336;--pr-paper:#f8f6f2}
.prd h1,.prd h2,.prd h3,.pr-name{font-weight:900;letter-spacing:-.055em;line-height:1.22;text-wrap:balance}
.prd h1{font-size:69px}.prd h2{font-size:56px}.prd h3{font-size:42px}.prd p{margin-top:14px;text-wrap:pretty}
.prd :is(.mark,em){background:none;padding:0;color:var(--pr-deep);font-weight:900}
.pr-cap{font-size:24px;font-weight:800;line-height:1.3;letter-spacing:.103em;text-transform:uppercase;margin-bottom:22px}
.pr-cap:before{content:'';display:inline-block;width:14px;height:20px;transform:skew(-26deg);background:var(--pr-deep);margin-right:17px}
.prd :is(figure,article){position:relative}.prd figure{margin:38px -52px;overflow:hidden}
.prd figure img{display:block;width:100%;height:auto;max-height:1090px;object-fit:contain}
.prd .pr-original{background:white}.prd .pr-original img{max-height:800px}
.prd-hero,.prd-scenes,.prd-glance,.prd:has(.pr-rail){background:var(--pr-bg);color:white;--pr-deep:var(--pr-signal)}
.prd-hero{padding-top:59px}.pr-display span{color:var(--pr-signal)}.pr-name{font-size:51px}.pr-display{font-size:73px;font-style:italic;letter-spacing:-.04em;line-height:1.08}
.prd-hero figure{margin:12px -52px 15px}.prd-hero .pr-scene{mask-image:linear-gradient(transparent,#000 6%,#000 91%,transparent)}
.prd-hero .pr-hook p{font-size:34px;color:#e3e5e7;margin-top:19px}
.prd .pr-move img{animation:prPush 6s ease-in-out infinite}
.prd.mo:not(.run) .pr-move img{animation-play-state:paused}
@keyframes prPush{0%,100%{transform:scale(1)}50%{transform:scale(1.06)}}
.prd:has(.pr-rail),.prd-glance{padding-top:0}
.pr-rail,.prd-glance{border-top:1px solid #ffffff40}.pr-rail h2,.prd-glance h2{font-size:29px;padding:29px 0 0;letter-spacing:-.035em}
.pr-summary{display:flex;justify-content:space-around;margin:30px -14px 0}
.pr-summary>div{flex:1;min-width:0;text-align:center;padding:0 15px}
.pr-summary>div+div{border-left:2px solid #ffffff36}
.pr-summary strong{display:block;font-size:60px;font-weight:900;font-style:italic;line-height:1.15;letter-spacing:-.045em}
.pr-summary strong.pr-long{font-size:43px}.pr-summary p{font-size:30px;margin-top:12px;line-height:1.36}
.pr-summary h3{font-size:36px}.prd i{font-weight:900;font-style:italic;color:var(--pr-deep);font-size:38px}
.pr-answer{font-weight:700;font-size:40px;line-height:1.4;border-left:6px solid var(--pr-deep);padding:0 0 0 27px;margin-top:39px;text-wrap:pretty}
.prd-features{background:#fff}.prd-features .pr-copy{display:flex;align-items:baseline;column-gap:26px;flex-wrap:wrap}
.prd-features .pr-copy h3{color:var(--pr-deep);font-size:39px}.pr-copy p{flex:1 1 355px;margin-top:9px}
.pr-measure{margin-top:32px}.pr-measure>div{display:grid;grid-template-columns:24% 1fr 24%;align-items:center;gap:20px;margin-top:20px}
.pr-measure span{background:#dddfe1}.pr-measure i{display:block;height:22px;background:var(--pr-deep)}.pr-measure strong{text-align:right;font-weight:900;font-size:39px}
.prd :is(ol,dl){margin-top:39px;border-bottom:2px solid var(--pr-line)}
.prd li,.prd dl>div{display:grid;gap:20px;grid-template-columns:minmax(0,28%) minmax(0,1fr);align-items:baseline;text-align:left;padding:21px 0;border-top:2px solid var(--pr-line)}
.prd li{grid-template-columns:57px minmax(0,31%) minmax(0,1fr);font-size:31px}.prd li b{font-size:33px}.prd dt{color:#505357}.prd dd{font-weight:700}
.pr-gallery{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:39px 22px;margin-top:38px}.pr-gallery figure{margin:0 0 20px}.pr-gallery figure img{aspect-ratio:1;object-fit:contain}
.pr-gallery>div:last-child:nth-child(odd){grid-column:1/-1}.pr-gallery h3{font-size:36px}.pr-gallery p{font-size:30px}
.prd-buy{background:white}.prd-buy figure{margin:-58px -52px 52px}
.pr-product{font-size:39px;font-weight:700;margin:30px 0 0;padding:26px 0 0;border-top:2px solid var(--pr-line)}
.pr-price{font-size:60px;font-weight:900;margin-top:18px}.pr-price small{font-size:37px;margin-left:6px}
.pr-action{display:flex;align-items:center;justify-content:space-between;padding:26px 45px;margin-top:42px;background:var(--pr-signal);color:#08090b;font-size:39px;font-weight:800}
.pr-action span{font:normal 54px/1 P,sans-serif}
`;
