import {test,expect} from '@playwright/test';
import {writeFile} from 'node:fs/promises';

test.use({baseURL:'http://127.0.0.1:5180'});

test('source-only PNG keeps every approved source pixel and makes no generation request',async({page})=>{
  const posts:string[]=[];
  page.on('request',request=>{if(request.method()==='POST'&&new URL(request.url()).pathname.startsWith('/api/'))posts.push(request.url());});
  await page.route('**/api/shortform/capability',route=>route.fulfill({json:{available:true}}));
  await page.goto('/tests/fixtures/shortform-studio.html');
  const result=await page.evaluate(async()=>{
    const {createShortformDraft}=await import('/src/shortform.ts');
    const {renderCarouselImage}=await import('/src/shortform-render.ts');
    const source=document.createElement('canvas');source.width=720;source.height=900;
    const ctx=source.getContext('2d')!;
    ctx.fillStyle='#c42b21';ctx.fillRect(0,0,720,900);
    ctx.fillStyle='#15a65a';for(const [x,y] of [[0,0],[696,0],[0,876],[696,876]])ctx.fillRect(x,y,24,24);
    ctx.fillStyle='#ffffff';ctx.font='bold 72px sans-serif';ctx.fillText('EXACT BRAND',60,460);
    const original=ctx.getImageData(0,0,720,900).data;
    const blob=await new Promise<Blob>(resolve=>source.toBlob(value=>resolve(value!),'image/png'));
    const file=new File([blob],'approved.png',{type:'image/png'});
    const asset={id:'approved',name:file.name,kind:'image',file,width:720,height:900,start:0,duration:1};
    const draft={...createShortformDraft(),format:'4:5',layout:'editorial',showText:false,title:'',motion:'still',sources:[asset]};
    const output=await renderCarouselImage(draft,new AbortController().signal);
    const bitmap=await createImageBitmap(output),canvas=document.createElement('canvas');canvas.width=bitmap.width;canvas.height=bitmap.height;
    const rendered=canvas.getContext('2d')!;rendered.drawImage(bitmap,0,0);bitmap.close();
    const actual=rendered.getImageData(0,0,720,900).data;let difference=0;
    for(let i=0;i<actual.length;i++)difference+=Math.abs(actual[i]-original[i]);
    let videoRejected=false;
    try{await renderCarouselImage({...draft,sources:[{...asset,kind:'video',mediaDuration:4}]},new AbortController().signal);}catch{videoRejected=true;}
    return {type:output.type,width:canvas.width,height:canvas.height,difference,videoRejected};
  });
  expect(result).toEqual({type:'image/png',width:720,height:900,difference:0,videoRejected:true});
  expect(posts).toEqual([]);
});

test('feed canvas renders each approved text once and refuses overflowing copy',async({page},testInfo)=>{
  await page.route('**/api/shortform/capability',route=>route.fulfill({json:{available:true}}));
  await page.goto('/tests/fixtures/shortform-studio.html');
  const result=await page.evaluate(async()=>{
    const {createShortformDraft}=await import('/src/shortform.ts');
    const {createShortformOverlay,shortformFonts}=await import('/src/shortform-canvas.ts');
    const {renderCarouselImage}=await import('/src/shortform-render.ts');
    const {readShortformSource}=await import('/src/shortform-media.ts');
    const title='새로운 계절의 시작',highlights='사진 속 제품의 형태와 라벨을 그대로 담았습니다.',label='상품 보기';
    const controller=new AbortController();
    const response=await fetch('/ads/home-carousel-sneaker.webp'),asset=await readShortformSource(new File([await response.blob()],'product.webp',{type:'image/webp'}),controller.signal);
    const draft={...createShortformDraft(),format:'4:5',title,highlights,motion:'still',sources:[asset],cta:[{label,url:'https://example.com/product'}]};
    await shortformFonts(draft,controller.signal);
    const expected=(title+highlights+label).replace(/\s/g,''),original=CanvasRenderingContext2D.prototype.fillText;
    const runs:Record<string,string>={},images:Record<string,string>={};let overflow='';
    try{
      for(const layout of ['editorial','immersive']){
        const lines:string[]=[];
        CanvasRenderingContext2D.prototype.fillText=function(text,x,y,maxWidth){lines.push(text);original.call(this,text,x,y,maxWidth);};
        createShortformOverlay({...draft,layout},0);runs[layout]=lines.join('').replace(/\s/g,'');
        CanvasRenderingContext2D.prototype.fillText=original;
        const file=await renderCarouselImage({...draft,layout},controller.signal);
        images[layout]=await new Promise<string>(resolve=>{const reader=new FileReader();reader.onload=()=>resolve(String(reader.result).split(',')[1]);reader.readAsDataURL(file);});
      }
      try{createShortformOverlay({...draft,layout:'editorial',title:'가\n'.repeat(40)},0);}catch(error){overflow=error instanceof Error?error.message:'';}
    }finally{CanvasRenderingContext2D.prototype.fillText=original;}
    return {runs,expected,overflow,images};
  });
  expect(result.runs).toEqual({editorial:result.expected,immersive:result.expected});
  expect(result.overflow).toBe('SHORTFORM_TEXT_OVERFLOW');
  for(const [name,base64] of Object.entries(result.images)){
    const path=testInfo.outputPath(name+'.png');
    await writeFile(path,Buffer.from(base64,'base64'));
    await testInfo.attach(name+'.png',{path,contentType:'image/png'});
  }
});
