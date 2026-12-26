import {createHash} from 'node:crypto';
// Shown for the minute in which a new release takes over. Self-contained: the
// standby instance serves no web assets yet.
const style=`body{margin:0;min-height:100vh;display:grid;place-items:center;background:#faf9f6;color:#1d1d1f;font-family:system-ui,-apple-system,'Apple SD Gothic Neo','Noto Sans KR',sans-serif;text-align:center;word-break:keep-all}
main{padding:32px 24px}b{font-size:32px;font-weight:800;letter-spacing:-1px}b i{font-style:normal;color:#ee7628}
h1{margin:28px 0 0;font-size:24px;letter-spacing:-.5px}p{margin:12px 0 0;font-size:16px;line-height:1.6;color:#55555b}
span{display:block;width:28px;height:28px;margin:32px auto 0;border:3px solid #e3e1dc;border-top-color:#ee7628;border-radius:50%;animation:r 1s linear infinite}
@keyframes r{to{transform:rotate(1turn)}}@media(prefers-reduced-motion:reduce){span{animation-duration:4s}}
html[lang=ko] [lang=en],html[lang=en] [lang=ko]{display:none}`;
// Same order as the app: the address, the saved choice, then the browser.
const script=`(function(){var root=document.documentElement,asked=new URLSearchParams(location.search).get('lang'),saved=null;
try{saved=localStorage.getItem('aiadcast.ui-language')}catch(e){}
var language=[asked,saved].filter(function(v){return v==='ko'||v==='en'})[0];if(language)root.lang=language;
function check(){fetch('/api/health',{cache:'no-store'}).then(function(r){if(!r.ok)throw 0;return r.json()}).then(function(h){if(h.ready===false)throw 0;location.reload()}).catch(function(){setTimeout(check,3000)})}
setTimeout(check,3000)})()`;
const hash=text=>`'sha256-${createHash('sha256').update(text).digest('base64')}'`;
const pageHeaders={'Content-Type':'text/html; charset=utf-8','Vary':'Accept, Accept-Language','Referrer-Policy':'no-referrer','Content-Security-Policy':`default-src 'none'; script-src ${hash(script)}; style-src ${hash(style)}; connect-src 'self'; base-uri 'none'; frame-ancestors 'none'`};
// Only a person opening a page asks for HTML; the app and its API calls keep
// the JSON answer they already know how to retry.
const wantsPage=req=>req.method==='GET'&&/\btext\/html\b/i.test(req.headers.accept??'');
function page(acceptLanguage=''){
 const language=/^\s*ko\b/i.test(acceptLanguage)?'ko':'en';
 return `<!doctype html><html lang="${language}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>aiadcast</title><style>${style}</style></head><body><main><b><i>ai</i>adcast</b><div lang="ko"><h1>잠시만 기다려 주세요.</h1><p>더 좋게 바꾸는 중이에요.<br>준비되면 자동으로 열려요.</p></div><div lang="en"><h1>One moment, please.</h1><p>We are updating aiadcast.<br>This page will reload when the update is complete.</p></div><span aria-hidden="true"></span></main><script>${script}</script></body></html>`;
}
export function answerStandby(req,res){
 const common={'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'};
 if(req.method==='GET'&&req.url.split('?')[0]==='/api/health'){
  res.writeHead(200,{...common,'Content-Type':'application/json','Retry-After':'3'});
  res.end(JSON.stringify({mode:'invite-beta',ready:false,state:'activating',commercialReady:false}));return;
 }
 if(wantsPage(req)){res.writeHead(503,{...common,...pageHeaders,'Retry-After':'3'});res.end(page(req.headers['accept-language']));return;}
 res.writeHead(503,{...common,'Content-Type':'application/json','Retry-After':'3'});
 res.end(JSON.stringify({error:{code:'CLOUD_ACTIVATING'}}));
}
