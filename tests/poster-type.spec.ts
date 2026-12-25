import {expect,test} from '@playwright/test';

// 광고 글자를 고쳐도 색 나눔·기울기·두께가 그대로인지, 바꾸지 않은 낱말은 원래 그림 그대로인지 본다.
test('고친 글자가 원래 색·기울기·두께를 따르고 그대로 둔 낱말은 바뀌지 않는다',async({page})=>{
 await page.goto('http://127.0.0.1:5180/');
 const seen=await page.evaluate(async()=>{
  const {writeLike,typeFonts}=await import(/* @vite-ignore */ '/src/poster-type.ts' as string);await typeFonts('커플화 캐주얼 스니커즈');
  const c=document.createElement('canvas');c.width=900;c.height=160;const g=c.getContext('2d')!;
  await document.fonts.load('900 100px "Aiadcast Ad"','커플화 스니커즈');
  g.font='900 100px "Aiadcast Ad"';g.lineJoin='miter';g.lineWidth=3;g.setTransform(1,0,-.2,1,50,0);let x=20;
  for(const [text,fill] of [['커플화 ','#c80010'],['스니커즈','#001540']]){g.fillStyle=g.strokeStyle=fill;g.fillText(text,x,115);g.strokeText(text,x,115);x+=g.measureText(text).width;}
  const out=writeLike(c,'커플화 스니커즈','캐주얼 스니커즈',{left:0,right:900,middle:false,core:{x:0,y:0,w:900,h:160}});
  const stat=(k:HTMLCanvasElement)=>{
   const d=k.getContext('2d')!.getImageData(0,0,k.width,k.height).data,red:number[]=[],navy:number[][]=[];
   for(let p=0;p<d.length;p+=4)if(d[p+3]>200){const x=p/4%k.width,y=Math.floor(p/4/k.width);if(d[p]>150&&d[p+1]<60)red.push(x);else if(d[p]<60&&d[p+2]<110)navy.push([x,y]);}
   // 남색 글자의 위쪽 3분의 1과 아래쪽 3분의 1이 가로로 얼마나 어긋나는지로 기울기를 잰다.
   const y0=navy.reduce((m,q)=>Math.min(m,q[1]),k.height),tall=navy.reduce((m,q)=>Math.max(m,q[1]),0)-y0,mean=(v:number[][])=>v.reduce((n,q)=>n+q[0],0)/v.length;
   return {red:red.length,navy:navy.length,redTo:red.reduce((m,x)=>Math.max(m,x),0),navyFrom:navy.reduce((m,q)=>Math.min(m,q[0]),k.width),slant:mean(navy.filter(q=>q[1]<y0+tall/3))-mean(navy.filter(q=>q[1]>y0+tall*2/3))};
  };
  return {score:out?.score,a:stat(c),b:out&&stat(out.canvas)};
 });
 expect(seen.score).toBeGreaterThan(.6);const {a,b}=seen as any;
 expect(b.redTo).toBeLessThan(b.navyFrom+30);
 expect(Math.abs(b.navy/a.navy-1)).toBeLessThan(.02);expect(Math.abs(b.slant-a.slant)).toBeLessThan(3);
 expect(Math.abs(b.red/a.red-1)).toBeLessThan(.2);
});
