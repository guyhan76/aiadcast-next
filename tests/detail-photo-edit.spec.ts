import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {expect,test} from '@playwright/test';
import sharp from 'sharp';
import {mockSession,protectedScreen} from './helpers/authenticated-session';

const digest=(bytes:Buffer)=>createHash('sha256').update(bytes).digest('hex');
const png=async(background:string)=>{
  const bytes=await sharp({create:{width:512,height:640,channels:3,background}}).png().toBuffer();
  return {src:'data:image/png;base64,'+bytes.toString('base64'),hash:digest(bytes)};
};

test('손목 사진 한 장만 정밀편집하고 비교 후 적용, 저장, 복원한다',async({page})=>{
  test.setTimeout(90_000);
  await protectedScreen(page,mockSession('detail-campaign-editor'));
  await page.addInitScript(()=>localStorage.setItem('aiadcast.ui-language','ko'));
  const [first,detail,worn,edited]=await Promise.all(['#2a303a','#c5b88c','#171721','#42865c'].map(png));
  const id='dp'+'5'.repeat(32);
  const updatedAt=new Date().toISOString();
  const data={projectId:id,version:1,productCampaign:true,theme:'ivory-gold',
    product:{id,name:'투톤 손목시계',category:'fashion',facts:[],offer:{policies:[]},reviews:[]},
    campaign:{look:'atelier',palette:'gold',roles:['cover','detail','use'],edition:{story:'craft',panels:['spread','plate','margin']},
      frames:['opening','material','experience'].map(purpose=>({purpose,tone:'ink',edge:'none'}))},
    images:[first,detail,worn].map(({src},i)=>({src,role:'scene',id:'p'+(i+1),alt:['시계','크라운','슈트 손목 연출'][i]})),
    blocks:[{id:'hero',type:'hero',variant:'scene',image:'p1',title:['손목 위의 그린']},
      {id:'detail',type:'features',items:[{image:'p2',title:'크라운의 조각감',body:[]}]},
      {id:'wear',type:'features',items:[{image:'p3',title:'슈트 손목 연출',body:[]}]},
      {id:'buy',type:'buy',title:['손목에 맞춰 고르세요'],actionText:'시계 고르기'}]};
  const quote={unit:'credit-v2',amount:5,policy:'delivered-2026-10-18'};
  const writes:string[]=[];
  page.on('request',r=>{if(r.method()==='POST')writes.push(new URL(r.url()).pathname);});
  await page.route('**/api/status',r=>r.fulfill({json:{generation:{enabled:true,selectiveEdit:true,selectiveEditProofVersion:1,creditQuote:quote},
    wallet:{available:0,reserved:0,credits:{available:40,reserved:0}},budget:{limitMicros:1000000}}}));
  await page.route('**/api/membership/detail-pages**',r=>r.fulfill({json:r.request().url().endsWith(id)?
    {page:data,updatedAt}:{pages:[{id,updatedAt,name:data.product.name,expiresAt:new Date(Date.now()+3600000).toISOString()}]}}));
  const jobId='edit-watch-001';
  const maskHash='a'.repeat(64);
  await page.route('**/api/selective-edits/upload',async r=>{
    const {sourceHash,sourceJobId,original,creditQuote,prompt,projectId,requestId,mask}=r.request().postDataJSON();
    expect(original.dataUrl).toBe(worn.src);
    expect(sourceHash).toBe(worn.hash);
    expect(creditQuote).toEqual(quote);
    expect(mask.mode).toBe('scene');
    expect(prompt).toContain('왼쪽 손목');
    expect(prompt).toContain('정장');
    const job={id:jobId,projectId,requestId,state:'ready',artifactId:edited.hash,
      artifact:{id:edited.hash,sha256:edited.hash,width:512,height:640,role:'creative',dataUrl:edited.src},
      selectiveEdit:{sourceHash,sourceJobId,sourceProjectId:sourceJobId,maskHash},
      preservation:{version:1,sourceHash,maskHash,resultHash:edited.hash,width:512,height:640,selectedPixels:512*640,
        changedSelectedPixels:512*640,changedOutsidePixels:0,bounds:{x:0,y:0,width:512,height:640},semanticQuality:'not-assessed'}};
    await page.route('**/api/generations/'+jobId+'/accept',route=>route.fulfill({json:{job:{...job,state:'accepted'}}}));
    return r.fulfill({json:{job}});
  });
  await page.goto('/#projects?media=detail');
  await page.locator('.detail-history-open').click();
  const frame=page.frameLocator('.dcs iframe');
  const wear=frame.locator('section[data-section$="-wear"]');
  const photos=()=>frame.locator('img').evaluateAll(images=>images.map(im=>im.getAttribute('src')));
  await expect(wear).toContainText('슈트 손목 연출');
  await expect(page.getByRole('button',{name:/기존 구성|화보형 구성/})).toHaveCount(0);
  await expect(wear.locator('.art')).toBeVisible();
  await wear.locator('img').click();
  const sheet=page.getByRole('dialog',{name:'선택 이유 고치기'});
  await sheet.getByLabel('이유 1').fill('손목 위의 투톤');
  await sheet.getByLabel('사진 배치').selectOption('left');
  await sheet.getByRole('button',{name:'정밀편집'}).click();
  const editor=page.getByRole('dialog',{name:'정밀 편집'});
  await expect(editor.getByAltText('편집할 사진')).toHaveAttribute('src',worn.src);
  await expect(editor.getByRole('textbox')).toHaveValue(/왼쪽 손목/);
  expect(writes).toEqual([]);
  page.once('dialog',async dialog=>{expect(dialog.message()).toContain('5 크레딧');await dialog.accept();});
  await editor.getByRole('button',{name:'수정하기 · 5 크레딧'}).click();
  await expect(editor.getByLabel('원본과 수정본 비교')).toBeVisible();
  expect(await photos()).toEqual([first.src,detail.src,worn.src]);
  await editor.getByRole('button',{name:'이 사진에 적용'}).click();
  await expect(wear.locator('.s-left')).toContainText('손목 위의 투톤');
  expect(await photos()).toEqual([first.src,detail.src,edited.src]);
  await page.reload();
  await expect(wear.locator('.s-left')).toContainText('손목 위의 투톤');
  expect(await photos()).toEqual([first.src,detail.src,edited.src]);
  const [download]=await Promise.all([page.waitForEvent('download'),page.getByRole('button',{name:'이미지로 받기'}).click()]);
  const bytes=readFileSync((await download.path())!);
  let offset=0;
  const pages:Buffer[]=[];
  while(bytes.readUInt32LE(offset)===0x04034b50){
    const size=bytes.readUInt32LE(offset+18);
    offset+=30+bytes.readUInt16LE(offset+26)+bytes.readUInt16LE(offset+28);
    pages.push(bytes.subarray(offset,offset+size));offset+=size;
  }
  expect(pages).toHaveLength(5);
  const pixel=await sharp(pages[3]).extract({left:230,top:180,width:1,height:1}).raw().toBuffer();
  expect(pixel[1]).toBeGreaterThan(pixel[0]+45);
  await wear.locator('img').click();
  await sheet.getByRole('button',{name:'원본으로 되돌리기'}).click();
  await sheet.getByRole('button',{name:'완료'}).click();
  await expect(wear.locator('img')).toHaveAttribute('src',worn.src);
  await wear.locator('img').click();
  await sheet.getByLabel('기기 사진 불러오기').setInputFiles({name:'local.png',mimeType:'image/png',buffer:Buffer.from(edited.src.split(',')[1],'base64')});
  await expect(sheet.getByAltText('선택한 사진')).toHaveAttribute('src',/^data:image\/jpeg/);
  await sheet.getByRole('button',{name:'완료'}).click();
  await expect(wear.locator('img')).toHaveAttribute('src',/^data:image\/jpeg/);
  expect(writes).toEqual(['/api/selective-edits/upload','/api/generations/'+jobId+'/accept']);
});
