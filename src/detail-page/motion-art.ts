import type {Category} from './schema.ts';
import {storyFor,type Story} from './campaign-layout.ts';

// A visual accent for the AI-selected story. Never use the example, a
// competing brand, a styling instruction or a generated caption as the SKU.
export const motionNames = {
  flare:'렌즈 반사', sweep:'금속 광택', ripple:'물결과 물방울', glow:'윤광',
  speed:'속도선', steam:'따뜻한 김', bubbles:'기포', droplets:'이슬',
  wind:'바람결', scan:'빛의 흐름', sunbeam:'자연광'
} as const;
export type Accent = keyof typeof motionNames;
export function productAccent(category:Category, item:string, suggestion?:Story):Accent {
  const name=item.toLowerCase().replace(/\s/g,'');
  if(/선글라스|썬글라스|선그라스|안경|아이웨어|sunglasses|eyewear|고글/.test(name))return 'flare';
  if(/시계|주얼리|목걸이|반지|귀걸이|watch|jewel/.test(name))return 'sweep';
  if(/세럼|앰플|수분|에센스|토너|serum|essence|toner/.test(name))return 'ripple';
  if(/파운데이션|립스틱|쿠션팩트|크림|향수|makeup|foundation/.test(name))return 'glow';
  const story=storyFor(category,item,suggestion);
  if(story==='movement')return 'speed';
  if(category==='beauty'||story==='routine')return 'glow';
  if(story==='taste'){
    if(/탄산|에이드|스파클링|콜라|soda/.test(name))return 'bubbles';
    if(/아이스|냉|샐러드|빙수|과일|주스|ice/.test(name))return 'droplets';
    if(/김치찌개|커피|국밥|차$|라면|수프|스프|전골|꼬치|구이|coffee/.test(name))return 'steam';
    return 'sunbeam';
  }
  if(story==='method')return 'scan';
  if(story==='silhouette')return 'wind';
  return 'sunbeam';
}

type Pen=CanvasRenderingContext2D;
const cycle=(n:number)=>n-Math.floor(n);
const tau=Math.PI*2;

// Local photo coordinates only. The camera never scales a product. Thin
// highlights have a non-white rim to stay visible on white pack shots.
export function lightPhoto(g:Pen, effect:Accent, w:number,h:number,t:number,tint:string){
  const u=Math.min(w,h);
  const wash=(x:number,y:number,r:number,color:string,strength:number)=>{
    const fill=g.createRadialGradient(x,y,0,x,y,r);
    fill.addColorStop(0,color);fill.addColorStop(1,color==='white'?'#ffffff00':color+'00');
    g.save();g.globalAlpha=strength;g.fillStyle=fill;g.fillRect(x-r,y-r,2*r,2*r);g.restore();
  };
  function glint(x:number,y:number,size:number){
    wash(x,y,size,tint,.39);
    g.save();g.translate(x,y);g.rotate(-.24);g.fillStyle='#fff';
    g.shadowColor='#fff';g.shadowBlur=size*.26;
    g.beginPath();g.moveTo(0,-size);
    for(let i=0;i<4;i++){g.quadraticCurveTo(0,0,size,0);g.rotate(Math.PI/2);}
    g.fill();g.restore();
  }
  if(effect==='sweep'||effect==='flare'||effect==='scan'){
    const lens=effect==='flare', scan=effect==='scan';
    const k=cycle(t/(lens?3.7:3.1));
    const x=w*(-.55+2.1*k), y=h*(.44+.07*Math.cos(t));
    g.save();g.translate(x,y);g.rotate(scan ? 0 : lens ? 0.55:.36);
    const s=u*(lens ? 0.245:.14),band=g.createLinearGradient(-s,0,s,0);
    band.addColorStop(0,'#ffffff00');band.addColorStop(.28,lens?'#81d4ff36':'#a076361a');
    band.addColorStop(.48,'#ffffff6b');band.addColorStop(.52,'#ffffff25');
    band.addColorStop(.63,lens?'#b6a5ff30':'#fffbe052');band.addColorStop(1,'#ffffff00');
    g.fillStyle=band;g.fillRect(-s,-h*2,2*s,h*4);g.restore();
    if(scan){
      g.fillStyle='#74e3ff95';g.fillRect(x,0,2,h);
      for(let i=0;i<18;i++)g.fillRect(x-10,h*(i+.5)/18,8,1);
    }else if(lens){
      wash(x,y,u*.25,'#8bcfff',.46);
      const ray=g.createLinearGradient(x-u*.42,0,x+u*.42,0);
      ray.addColorStop(0,'#ffffff00');ray.addColorStop(.5,'#fff');ray.addColorStop(1,'#ffffff00');
      g.fillStyle=ray;g.fillRect(x-u*.42,y,u*.84,2);
      glint(x,y,u*.043);
      for(let i=0;i<3;i++)wash(w*.5+(w*.5-x)*(.45+i*.28),h*(.58+i*.033),u*(.027+.014*i),i%2?tint:'#70dafb',.32);
    }else{
      for(const [cx,cy] of [[.24,.42],[.71,.32],[.66,.69]]){
        const v=1-Math.min(1,Math.abs((cx*w+Math.tan(.36)*(cy*h-y)-x)/(.24*w)));
        if(v>.04)glint(w*cx,h*cy,u*.07*v*v);
      }
    }
    return;
  }
  if(effect==='speed'){
    const colors=['#fff',tint,'#ff663a'];
    for(let i=0;i<19;i++){
      const x=cycle(i*.618+t*(.8+.13*(i%4)))*1.95*w;
      const y=h*(.05+(i%10)*.096),len=w*(.26+.064*(i%6));
      const line=g.createLinearGradient(x-len,0,x,0);
      line.addColorStop(0,'transparent');line.addColorStop(.83,colors[i%3]);line.addColorStop(1,'transparent');
      g.save();g.globalAlpha=i%10>=3&&i%10<=6 ? 0.22:.68;
      g.strokeStyle=line;g.lineWidth=u*(i%4 ? 0.004:.011);g.beginPath();
      g.moveTo(x-len,y+.08*len);g.lineTo(x,y-.04*len);g.stroke();g.restore();
    }
    return;
  }
  if(effect==='ripple'||effect==='droplets'||effect==='bubbles'){
    if(effect==='ripple'){
      for(let i=0;i<3;i++){
        const a=cycle(t/3+i/3),r=u*(.02+a*.64);
        g.save();g.globalAlpha=Math.sin(a*Math.PI)*.62;
        g.beginPath();g.ellipse(w*.29,h*.8,r,r*.29,-.14,0,tau);
        g.lineWidth=5;g.strokeStyle='#55b9eb66';g.stroke();
        g.strokeStyle='#ffffffef';g.lineWidth=2;g.stroke();g.restore();
      }
    }
    for(let i=0;i<16;i++){
      const a=cycle(t/(3+i%4)+i*.618);
      const x=w*((i%2 ? 0.79:.015)+cycle(i*.31)*.19+.025*Math.sin(a*tau+i));
      const y=h*(effect==='bubbles'?1-a:effect==='ripple'?a:cycle(i*.73)+a*a*.1);
      const r=u*(.007+(i%5)*.004);
      g.save();g.globalAlpha=Math.sin(a*Math.PI)*.84;
      const drop=g.createRadialGradient(x,y-r*.25,r*.18,x,y,r);
      drop.addColorStop(0,'#ffffff08');drop.addColorStop(.7,'#4f9bc34d');drop.addColorStop(1,'#ffffffcf');
      g.fillStyle=drop;g.beginPath();g.arc(x,y,r,0,tau);g.fill();
      g.strokeStyle='white';g.lineWidth=Math.max(1,r*.15);g.beginPath();
      g.arc(x,y,r*.64,3.5,4.73);g.stroke();g.restore();
    }
    wash(w*(.5+.38*Math.cos(t)),h*.8,u*.4,'#86d9ff',.22);
    return;
  }
  if(effect==='steam'||effect==='wind'){
    const steam=effect==='steam';
    for(let i=0;i<7;i++){
      const a=cycle(i*.31+t/(steam?3.2:2.7)),x=w*(steam ? 0.25+i*.08:2*a-1);
      const y=h*(steam ? 0.65-.48*a:.1+i*.125), wave=Math.sin(t*2+i)*u*.08;
      g.save();g.globalAlpha=Math.sin(a*Math.PI)*.44;
      const stroke=g.createLinearGradient(x,y,steam?x:x+w,steam?y-h*.33:y);
      stroke.addColorStop(0,'transparent');stroke.addColorStop(.5,steam?'#fff':tint);stroke.addColorStop(1,'transparent');
      g.strokeStyle=stroke;g.lineWidth=u*(steam ? 0.029:.004);g.lineCap='round';g.beginPath();g.moveTo(x,y);
      if(steam){g.filter='blur(7px)';g.bezierCurveTo(x+wave,y-h*.14,x-wave,y-h*.19,x+wave/2,y-h*.33);}
      else g.bezierCurveTo(x+.27*w,y+wave,x+w*.53,y-wave,x+w,y-.13*h);
      g.stroke();g.restore();
    }
    if(steam)return;
  }
  wash(w*(.5+.48*Math.sin(t*1.4)),h*.16,u*.7,effect==='glow'?'#ffd4b9':'#ffdb88',.4);
  for(let i=0;i<10;i++){
    const a=cycle(t/4+i*.618),x=w*(i%2 ? 0.93-.18*cycle(i*.35):.01+.21*cycle(i*.31));
    const y=h*(1-a),r=u*(.008+.017*(i%4))*Math.sin(a*Math.PI);
    if(r>.5)wash(x,y,r,i%2?'white':tint,.75);
  }
}
