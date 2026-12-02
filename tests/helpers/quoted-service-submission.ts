import {expect,type Page} from '@playwright/test';

export async function mockQuotedServiceSubmission(page:Page){
 const admitted=new Set<string>();
 await page.route('**/api/status',r=>r.fulfill({json:{generation:{enabled:true,batchVersion:1,photoPurposes:true,creditQuote:{unit:'credit-v2',amount:5,policy:'delivered-2026-10-18'}},wallet:{available:0,reserved:0,credits:{available:100,reserved:0}},budget:{limitMicros:1000000}}}));
 await page.route('**/api/generations',r=>{
  if(r.request().method()!=='POST')return r.fallback();
  const body=r.request().postDataJSON();
  expect(body.batch.quote.creditsUsed).toBe(5);
  expect(body.requestId).toBe(body.batch.id);
  expect(admitted.has(body.requestId)).toBe(false);
  expect(body.request.subjectType).toBe('service');
  admitted.add(body.requestId);
  return r.fulfill({status:202,json:{id:body.requestId}});
 });
 await page.route('**/api/ad-batches/*',r=>{
  const id=new URL(r.request().url()).pathname.split('/').at(-1)!;
  expect(admitted.has(id)).toBe(true);
  return r.fulfill({json:{id,jobs:[]}});
 });
 return async function submit(){
  const before=admitted.size;
  const acknowledgment=page.getByRole('checkbox',{name:/위 내용을 확인했으며/});
  if(await acknowledgment.isVisible()){
   await acknowledgment.check();
   await page.getByRole('button',{name:'확인하고 진행',exact:true}).click();
  }
  await page.locator('.create-page').getByRole('button',{name:/^(광고 생성|Generate ad)$/}).click();
  const dialog=page.getByRole('dialog',{name:/^(광고 생성 확인|Confirm generation)$/});
  await expect(dialog.locator('dd')).toHaveText(['100','5','95']);
  expect(admitted.size).toBe(before);
  await dialog.getByRole('button',{name:/^(확인|Confirm)$/}).click();
  await expect.poll(()=>admitted.size).toBe(before+1);
  await expect(page).toHaveURL(/#studio$/);
 };
}
