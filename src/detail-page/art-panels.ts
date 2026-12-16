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
`;
