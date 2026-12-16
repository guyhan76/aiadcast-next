import type {DetailPage} from './schema.ts';
import type {Frame} from './shoot.ts';

type Treatment='left'|'right'|'inset'|'full'|'spread'|'intro'|'end'|'portrait-panel'|'texture';

// Use the editorial purpose, the chosen composition, the visible copy and the
// neighbouring spreads. An unavailable safe edge never suppresses art direction.
export function panelDesigns(page:DetailPage,frames:Frame[]) {
  const campaign=page.campaign!;
  const forms=campaign.edition!.panels;
  const beauty=page.product.category==='beauty';
  const fast=campaign.edition!.story==='movement';
  const used:Treatment[]=[];
  return frames.map(({purpose},i)=>{
    const role=campaign.roles[i];
    const first:Treatment=fast?'right':'left';
    const second:Treatment=fast?'left':'right';
    const subject:Treatment[]=
      purpose==='ingredients'?['inset','intro','spread']:
      purpose==='material'?(beauty?['texture',first,'inset']: [first,'texture','inset']):
      purpose==='evidence'?['intro',first,'spread']:
      purpose==='finish'?['end','intro']:
      purpose==='context'?['spread','intro','inset']:
      purpose==='application'||purpose==='experience'?(beauty?['portrait-panel',second,'full']:[second,'portrait-panel','full']):[];
    const requested:Treatment[]=[];
    switch(forms[i]){
      case 'rail': requested.push(first,second);break;
      case 'band': requested.push('spread');break;
      case 'plate': requested.push('inset');break;
      case 'margin': requested.push('portrait-panel');break;
      case 'sequence': requested.push('intro');break;
      case 'journal': requested.push('texture');break;
      case 'spread': requested.push('full');
    }
    const wide=role==='context'||role==='finish';
    const pool:Treatment[]=[...subject.slice(0,1),...requested,...subject.slice(1),'full','inset','intro','spread'];
    const layout=pool.find(l=>!(wide&&['left','right','portrait-panel'].includes(l))&&!used.slice(-2).includes(l))??'full';
    if(i)used.push(layout);
    return layout;
  });
}

export const artCss=String.raw`
.s-page.art{--rule:color-mix(in srgb,var(--hint) 43%,transparent);--wash:color-mix(in srgb,var(--hint) 11%,var(--bg));background-color:var(--bg)}
.art figure{overflow:hidden}
.art.s-hero{background:radial-gradient(ellipse at 52% 32%,var(--wash),var(--bg) 67%)}
.art.s-hero .s-mast{padding:68px 58px 29px}
.art.s-hero .s-brand{font-size:63px;letter-spacing:.11em}
.art.s-hero .s-name{font-size:30px;letter-spacing:.04em}
.art.s-hero h1{font-size:69px;line-height:1.23;padding:16px 62px 49px}
.art.s-hero p{padding:43px 68px 59px;font-size:37px}
.art.s-hero.s-top h1{padding-bottom:16px}
.art.s-hero.s-bottom h1{padding:32px 54px 19px}
.art.s-hero.s-bottom h1+p{padding-top:0}
.art.s-craft.s-hero h1,.art.s-portrait.s-hero h1,.art.s-routine.s-hero h1{font-weight:500;color:var(--hint)}
.art.s-craft.s-hero .s-brand,.art.s-routine.s-hero .s-brand{font-size:68px}
.art.s-craft.s-hero .s-mast:after,.art.s-routine.s-hero .s-mast:after{content:"";display:block;width:64px;border-top:2px solid var(--rule);margin:31px auto 0}
.art.s-panel{padding:0}
.art .art-note{text-align:left;min-width:0;padding:46px 58px 64px}
.art .art-note h2,.art .art-note p{padding:0;line-height:1.32;text-wrap:pretty}
.art .art-note h2{font-size:49px;font-weight:700;letter-spacing:-.045em}
.art .art-note p{margin-top:24px;line-height:1.55;font-size:33px;opacity:.91}
.art .art-note h2:empty{display:none}
.art .art-note h2:empty+p{margin-top:0}
.art .art-note:empty{display:none}
.art.s-left,.art.s-right{display:grid;grid-template-columns:55% minmax(0,1fr);align-items:center;padding-block:55px;background:linear-gradient(122deg,var(--bg),var(--wash))}
.art.s-right{grid-template-columns:minmax(0,1fr) 55%}
.art.s-right figure{grid-column:2;grid-row:1}
.art.s-left .art-note,.art.s-right .art-note{padding:38px;margin:0}
.art:is(.s-left,.s-right)>dl{grid-column:1/-1}
.art.s-right .art-note{grid-column:1;grid-row:1}
.art.s-panel .art-note{margin-top:0}
.art.s-left .art-note:before,.art.s-right .art-note:before{content:"";display:block;width:71px;border-top:3px solid var(--hint);margin-bottom:33px}
.art:is(.s-left,.s-right) .art-note h2{font-size:46px;line-height:1.34}
.art:is(.s-left,.s-right) .art-note p{font-size:32px}
.art.s-full .art-note{text-align:center}
.art.s-bottom.s-full .art-note,.art.s-bottom.s-end .art-note{margin-top:-32px;position:relative;z-index:2}
.art.s-top.s-intro .art-note,.art.s-top.s-texture .art-note{margin-bottom:-30px;position:relative;z-index:2}
.art.s-texture .art-note,.art.s-spread .art-note{display:flex;align-items:baseline;justify-content:space-between;gap:38px;padding:57px 52px}
.art.s-spread .art-note{border-bottom:1px solid var(--rule);margin-inline:46px;padding-inline:0}
.art:is(.s-spread,.s-texture) .art-note p{flex:1 0 48%;margin:0;font-size:32px}
.art.s-texture .art-note h2{color:var(--hint)}
.art.s-portrait-panel{padding:50px 0 58px}
.art.s-portrait-panel figure{margin-left:132px}
.art.s-portrait-panel .art-note{position:relative;background:var(--bg);padding:37px 42px 0 55px;width:87%;border-top:2px solid var(--rule);margin-top:0}
.art.s-panel.s-portrait-panel.s-bottom .art-note{margin-top:-61px;z-index:2}
.art.s-portrait-panel .art-note h2{font-size:52px;font-weight:500}
.art.s-inset{padding:65px 69px;background:linear-gradient(160deg,var(--wash),var(--bg) 64%)}
.art.s-inset .art-note{text-align:right;padding:38px 0 0 38px}
.art.s-inset .art-note h2{font-size:54px;font-weight:500}
.art.s-intro .art-note{text-align:center;padding:75px 66px 53px}
.art.s-intro .art-note h2{font-size:57px;color:var(--hint)}
.art.s-end .art-note{text-align:center;padding:55px 65px 28px}
.art.s-end .art-note h2{font-size:53px;font-weight:500}
.art.s-proof,.art.s-formula{padding:70px 0;background:radial-gradient(ellipse at 50% 60%,var(--wash),var(--bg) 68%)}
.art.s-proof .s-orbit figure{mask-image:none;align-self:center}
.art.s-panel>.s-figures,.art.s-panel>.s-notes,.art.s-panel>.s-actives{padding-bottom:24px}
.art.s-proof .s-side{padding-inline:14px}
.art.s-proof .s-side dd{font-size:44px}
.art.s-proof .s-figures>div{padding-block:30px}
.art.s-formula .s-actives{gap:18px 35px;margin-top:40px}
.art.s-formula .s-actives>div{padding:28px 0 12px;text-align:left;border-top:2px solid var(--rule)}
.art.s-formula .s-actives dd{margin-top:14px;font-size:31px}
.art.s-spec{border-top:1px solid var(--rule)}
.art.s-close{background:linear-gradient(var(--bg),var(--wash));padding:77px 56px 93px}
.art.s-close h2{font-size:56px;letter-spacing:-.04em}
.art.s-close .s-action{min-width:64%;padding:28px 42px;font-size:36px;gap:25px}
.art.s-close .s-brand{font-size:50px}
/* In a verified clear edge, carry the image into the type. Never cover the
   body of an edited photo or a photo without a confirmed quiet edge. */
.art.s-hero.s-top figure,.art.s-intro.s-top figure{margin-top:-52px}
.art.s-hero.s-top :is(h1,.s-mast),.art.s-hero.s-bottom h1{position:relative;z-index:2}
.art.s-hero.s-bottom figure+h1{margin-top:-61px}
.art.s-hero.s-top figure:after{background:linear-gradient(var(--bg),transparent 22%)}
.art.s-hero.s-top h1{padding-bottom:54px}
.art.s-hero.s-bottom figure:after{background:linear-gradient(transparent 78%,var(--bg))}
.art.s-routine.s-texture,.art.s-portrait.s-texture{background:radial-gradient(ellipse at 50% 104%,var(--wash),var(--bg) 74%)}
.art.s-routine.s-formula .s-actives>div{border-top:0;padding:32px 26px;background:linear-gradient(145deg,var(--wash),transparent)}
.art.s-routine.s-proof .s-side>div{padding-block:22px;border-block-end:1px solid var(--rule)}
.art.s-movement.s-panel .art-note h2,.art.s-movement.s-proof h2{font-weight:900;letter-spacing:-.055em}
.art.s-movement.s-panel .art-note:before{height:8px;background:var(--hint);width:61px;transform:skew(-21deg);border:0}
.art.s-track .s-figures{display:flex;flex-wrap:wrap;justify-content:center;font-variant-numeric:tabular-nums;margin:45px 42px 24px}
.art.s-track .s-figures>div{display:flex;flex:1 0 30%;flex-direction:column-reverse;gap:14px;padding:25px;border:0;border-left:3px solid var(--hint);text-align:left}
.art.s-track .s-figures dd{margin:0;font-size:54px;line-height:1.15;font-weight:900;font-style:italic}
.art.s-track .s-figures dt{font-size:29px}
.art.s-original.s-hero{background:var(--bg)}
.art.s-original.s-hero .s-mast{padding:60px 50px 31px}
.art.s-original .s-opening{padding:5px 62px 67px}
.art.s-original .s-opening h1{padding:0;line-height:1.24;letter-spacing:-.055em}
.art.s-original .s-opening p{padding:20px 0 0;font-size:34px;line-height:1.5}
.art.s-original.s-hero figure,.art.s-original.s-panel figure{margin:0;background:white}
.art.s-original.s-hero figure img{max-height:1150px;object-fit:contain}
.art.s-original.s-movement .s-opening h1{background:none;color:var(--fg)}
.art.s-original.s-panel.s-portrait-panel figure{margin-left:110px}
.art.s-original.s-lens{position:relative;display:grid;align-items:center;grid-template-columns:55% 45%;padding:62px 0;
 background:radial-gradient(ellipse at 15% 0%,color-mix(in srgb,var(--foil) 20%,var(--dark)),var(--dark) 70%)}
.art.s-original.s-lens.s-reverse{grid-template-columns:45% 55%;background:radial-gradient(ellipse at 95% 100%,color-mix(in srgb,var(--foil) 22%,var(--dark)),var(--dark) 70%)}
.art.s-lens .s-loupe{position:relative;margin:0 16px 0 49px;border:2px solid var(--hint);padding:12px;border-radius:50%}
.art.s-lens .s-loupe figure{position:relative;aspect-ratio:1;overflow:hidden;border-radius:50%;isolation:isolate}
.art.s-lens .s-loupe figure img{position:absolute;left:50%;top:50%;width:227%;max-width:none;height:auto;transform:translate(calc(-1 * var(--x)),calc(-1 * var(--y)))}
.art.s-lens.s-reverse .s-loupe{grid-column:2;grid-row:1;margin:0 49px 0 16px}
.art.s-lens .art-note{padding:30px 41px}
.art.s-lens .art-note h2{font-weight:600;color:var(--hint);font-size:44px}
.art.s-lens .art-note h2:before{content:"";display:block;width:64px;border-top:2px solid var(--hint);margin:0 0 24px}
.art.s-lens .art-note p{font-size:32px;line-height:1.54}
.art.s-lens.s-reverse .art-note{grid-column:1;grid-row:1;padding-left:55px}
.art.s-lens:is(.s-movement,.s-method) .s-loupe,.art.s-lens:is(.s-movement,.s-method) .s-loupe figure{border-radius:0}
.art.s-lens.s-movement .s-loupe{padding:0;border:0}
.art.s-original.s-craft.s-spec .s-record dd{font-weight:600}
.art.s-original.s-craft.s-close .s-brand{letter-spacing:.16em}
.tone-emerald{--paper:#faf8ef;--dark:#032921;--foil:#f4d693}
.art.s-original.s-craft.s-hero .s-mast{padding:72px 40px 14px;margin:0;background:white;color:var(--dark)}
.art.s-original.s-craft.s-hero .s-mast .s-name{color:var(--dark)}
.art.s-original.s-craft.s-hero .s-opening{padding:64px 52px 55px}
.art.s-original.s-craft.s-hero .s-opening h1{font-size:64px}
.art.s-original.s-craft.s-hero .s-mast:after{width:90px}
.art.s-original.s-craft.s-hero .s-brand{font-size:79px}
.art.s-original.s-craft.s-hero figure{padding:0 28px}
.art.s-original.s-craft.s-spec .s-record>div{grid-template-columns:43% 1fr}
.art.s-original .s-sheet img{position:absolute;top:0;left:0;width:100%;margin-top:var(--paper-top);max-height:none!important}
.art.s-original.s-hero .s-sheet{padding:0!important}
.art.s-original.s-lens.s-reverse .s-loupe,.art.s-original.s-lens.s-reverse figure{border-radius:0}
.art.s-original.s-lens.s-reverse .s-loupe{margin:0;border:0;padding:0}
.art.s-original.s-lens.s-reverse figure{aspect-ratio:4/3}
.art.s-original.s-lens.s-reverse figure img{width:255%}
.art.s-original.s-lens.s-ribbon{padding:0;grid-template-columns:46% 54%}
.art.s-original.s-lens.s-ribbon .s-loupe{padding:0;margin:0;border-radius:0;border:none}
.art.s-original.s-lens.s-ribbon .s-loupe figure{border-radius:0;aspect-ratio:4/5}
.art.s-original.s-lens.s-ribbon .art-note{padding:44px 52px}
.art.s-original.s-lens.s-ribbon .art-note h2{font-size:48px}
.art.s-original.s-craft.s-hero.s-paper .s-opening{padding-bottom:48px}
.art.s-original.s-craft.s-spread .art-note{margin:0;padding-inline:52px}
.art.s-original.s-craft.s-spread .art-note h2{font-size:43px}
`;
