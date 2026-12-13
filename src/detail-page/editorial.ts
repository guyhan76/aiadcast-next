// The app and its JPEG/video exports share this stylesheet; legacy layouts opt out.
export const splitIllustration = `<div class="split-demo">
<div class="split-glass"><div class="pane left mot"><b>입력 A</b><i></i><i></i><i></i><i></i></div>
<div class="pane right mot"><b>입력 B</b><div class="bars"><i></i><i></i><i></i><i></i><i></i></div></div></div>
<p>화면 분할 예시 · 기능 설명용 도식</p></div>`;

export const editorialCss = `
.split-demo{margin:46px auto 0;color:#1a3342}
.split-demo p{text-align:center;margin:26px 0 0;color:#d0dee9;font-weight:600;font-size:31px}
.light .split-demo p{color:#384958}
.split-glass{position:relative;height:266px;border:12px solid #182937;border-radius:24px;overflow:hidden;background:#182937;box-shadow:0 20px 52px #18304020}
.pane{position:absolute;top:0;bottom:0;padding:32px 35px;width:49.6%;overflow:hidden}
.pane b{font-size:32px;display:block;margin-bottom:25px}
.pane.left{left:0;background:#e4effd;animation:splitLeft 4s ease-in-out infinite}
.pane.left i{display:block;width:89%;height:10px;margin:14px 0;background:#698db3;border-radius:6px}
.pane.left i:nth-child(3){width:67%}.pane.left i:last-child{width:53%}
.pane.right{right:0;color:#ecfffd;background:#124759;animation:splitRight 4s ease-in-out infinite}
.bars{display:flex;align-items:end;gap:13px;height:104px}.bars i{flex:1;background:#7be6cc;height:47%;border-radius:4px}
.bars i:nth-child(2){height:68%}.bars i:nth-child(3){height:60%}.bars i:nth-child(4){height:82%}.bars i:last-child{height:100%}
@keyframes splitLeft{0%,18%,100%{width:100%}39%,90%{width:49.6%}}
@keyframes splitRight{0%,18%,100%{transform:translateX(104%)}39%,90%{transform:none}}
.rd{overflow-wrap:anywhere;font-variant-numeric:tabular-nums}
.rd.night-violet{--ink:#0e1c30;--ink2:#192e45;--acc:#9addff;--on-acc:#091f39;--acc2:#79bdef;--leye:#164f8a;--lmark:#143964;--lmark-t:#fff;--paper:#f2f6fb}
.rd.ivory-gold{--ink:#30251f;--ink2:#413329;--paper:#faf6ef;--ltext:#34271e;--leye:#755434;--acc:#eed39d}
.rd.paper-mint{--acc:#98eed6;--ink:#102520;--leye:#185d4b}
.rd .pad,.rd .features,.rd .seasons{padding-top:82px}
.rd .pad{padding-bottom:76px}
.rd .hero .product-line{margin-bottom:34px;font-size:30px;font-weight:650;line-height:1.4;letter-spacing:-.01em;opacity:.85}
.rd .hero h1,.rd .hero h1.uline{font-size:68px;letter-spacing:-.038em;line-height:1.19;margin:0 0 27px}
.rd .hero .eyebrow{display:none}
.rd .eyebrow{font-size:25px;letter-spacing:.13em}
.rd .hero.dark{background:linear-gradient(145deg,var(--ink2),var(--ink) 72%)}
.rd .h2,.rd .h2.sm{font-size:51px;line-height:1.27;letter-spacing:-.035em}
.rd .mark,.rd .hero h1 .mark{padding:0;color:var(--acc);background:transparent}
.rd .light .mark,.rd .hero h1.uline .mark{color:var(--leye);background:none}
.rd .hero h1.uline .mark:after{display:none}
.rd .lead,.rd .feat p,.rd .cap p,.rd .answer,.rd .summary span,.rd .pain small,.rd .policy div,.rd .spec,.rd .stats span,.rd .tile figcaption,.rd .angle-grid figcaption,.rd .wx div,.rd .sw p{font-size:36px;line-height:1.47;letter-spacing:-.02em}
.rd .lead.bar{border:0;padding-left:0}
.rd .badge,.rd .chip,.rd .feat .chip,.rd .pill,.rd .price small,.rd .tile figcaption small,.rd .icons div,.rd .wx small{font-size:30px;line-height:1.32}
.rd .hero.light .chips{margin-top:32px}
.rd .hero-shot.full,.rd .studio,.rd .stage{-webkit-mask-image:none;mask-image:none}
.rd .hero-shot.full,.rd .hero-shot.studio{margin-top:50px;height:auto}
.rd .hero-shot.full img,.rd .hero-shot.studio img,.rd .feat-img img,.rd .feat-img.wide img{
position:relative;inset:auto;display:block;width:100%;height:auto;max-height:1120px;object-fit:contain;transform:none;animation:none}
.rd .light em{color:var(--leye)}
.rd .policy:empty{display:none}
.static.rd .hero-shot.kb img{transform:none}
.rd:not(.static) .hero-shot.kb img{animation:heroFit 6s ease-in-out infinite}
@keyframes heroFit{0%,100%{transform:scale(.965)}50%{transform:scale(1)}}
.rd .feat-img,.rd .feat-img.wide{height:auto;margin:0 40px;border-radius:24px;background:var(--paper)}
.rd .feat{margin-bottom:66px}.rd .feat:last-child{margin-bottom:18px}
.rd .feat-body{grid-template-columns:79px minmax(0,1fr);padding:36px 50px 0;gap:13px}
.rd .feat h3{font-size:44px;line-height:1.28}.rd .feat .num{font-size:43px}
.rd .feat p,.rd .cap p,.rd .summary span,.rd .pain small{color:rgba(255,255,255,.86)}
.rd .feat h3 .chip{display:inline-block;max-width:100%;margin:9px 0 9px 14px;white-space:normal}
.rd .icons,.rd .stats,.rd .swatches,.rd .grid,.rd .duo{grid-template-columns:repeat(2,minmax(0,1fr))!important;row-gap:28px}
.rd .stats b{font-size:49px}
.rd .stats div:nth-child(odd){border-left:0}.rd .stats div:last-child:nth-child(odd){grid-column:1/-1}
.rd .summary{grid-template-columns:1fr}
.rd .summary div{padding:27px 0;border:0;border-bottom:1px solid var(--line);display:grid;grid-template-columns:82px 1fr}
.rd .summary strong{margin:0;font-size:39px}.rd .summary span{grid-column:2}
.rd .pain{font-size:37px;align-items:flex-start}.rd .pain small{margin-top:10px}
.rd .pain svg{margin-top:5px}
.rd .spec{table-layout:fixed}.rd .spec th,.rd .spec td{padding:22px 24px}
.rd .spec th{width:32%;color:var(--muted)}
.rd .policy div{grid-template-columns:minmax(145px,29%) minmax(0,1fr)}
.rd .price-row{flex-wrap:wrap}.rd .price{min-width:0}.rd .price strong{font-size:56px}
.rd .grid .tile img,.rd .duo .tile img{height:auto;object-fit:contain;mask-image:none}
.rd .stage{height:1190px}.rd .scene{inset:0;background:var(--ink);animation-timing-function:linear}
.rd .scene img{height:858px;object-fit:contain;transform:none;animation:none}
.rd .scene .cap{position:relative;bottom:auto;background:none;padding:34px 56px 54px}
.rd .cap b{font-size:23px}.rd .cap h3{font-size:42px}.rd .dots{display:none}
.static.rd .stage,.static.rd .scene,.static.rd .scene img{height:auto}
.static.rd .scene img{max-height:1118px}
.rd .stage.n2 .scene{animation-name:pair}
.rd .stage.n3 .scene{animation-name:triple}
.rd .stage.n4 .scene{animation-name:quad}
@keyframes pair{0%,50%{opacity:1}54%,100%{opacity:0}}
@keyframes triple{0%,33.34%{opacity:1}36%,100%{opacity:0}}
@keyframes quad{0%,25%{opacity:1}28%,100%{opacity:0}}
.rd.ivory-gold .hero-copy,.rd.ivory-gold .features .head{text-align:center}
.rd.ivory-gold .hero .badges{justify-content:center}
.rd.ivory-gold .hero h1,.rd.ivory-gold .h2{font-weight:700}
.rd.ivory-gold .feat-img{border-radius:0;margin:0 60px}
.rd.night-lime .features .num{font-style:italic}
.rd .price-card:has(.price-row>div:only-child:empty):has(dl:empty){display:none}
`;
