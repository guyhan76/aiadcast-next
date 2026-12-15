import {readFileSync} from 'node:fs';
import {expect,test} from '@playwright/test';
import {draftFromInput} from '../src/detail-page/draft';
import {mockSession,protectedScreen} from './helpers/authenticated-session';

// Mock all API requests by default. No real reports, generation, or payments.
const id='dp'+'8'.repeat(32);
const photo='data:image/png;base64,'+readFileSync(new URL('./fixtures/detail-page/tumbler-front.png',import.meta.url)).toString('base64');
const fixtureStatus={generation:{enabled:true},wallet:{available:0,reserved:0,credits:{available:100,reserved:0}},budget:{limitMicros:0},detailPagePlan:{available:false,credits:5}};
const original={id:'p1',src:photo,role:'original' as const,alt:'fixture original'};
const scene={id:'p2',src:photo,role:'scene' as const,alt:'fixture scene'};
const draft=draftFromInput({name:'테스트 텀블러',category:'living',photos:[original,scene],points:['보온'],facts:[],price:null,delivery:null,badge:null},id);
const pageFixture={...draft,projectId:id,product:{...draft.product,id},images:[original,scene]};

test.beforeEach(async({page})=>{
 await protectedScreen(page,mockSession('launch-safety-member'));
 await page.addInitScript(()=>localStorage.setItem('aiadcast.ui-language','ko'));
});

test('in-app menu can report an AI result, accepts only a receipt and safely retries',async({page})=>{
 const calls:Record<string,string>[]=[];
 await page.route('**/api/membership/records/cases',r=>{
  calls.push(r.request().postDataJSON());
  return r.fulfill({json:calls.length===1?{}:{caseId:'20261215-0012'}});
 });
 await page.goto('/#home');
 await page.getByRole('button',{name:'메뉴 열기'}).click();
 const panel=page.locator('#workspace-menu .ai-safety-report');
 await panel.locator('summary').click();
 const submit=panel.getByRole('button',{name:'신고하기'});
 await expect(submit).toBeDisabled();
 await panel.locator('textarea').fill('정밀편집 결과의 문구가 타인을 사칭합니다.');
 await submit.click();
 await expect(panel.getByRole('alert')).toBeVisible();
 await submit.click();
 await expect(panel.getByRole('status')).toContainText('20261215-0012');
 expect(calls).toHaveLength(2);
 expect(calls[0]).toEqual(calls[1]);
 expect(calls[0]).toEqual({category:'complaint',requestId:expect.stringMatching(/^[a-f0-9-]{36}$/),description:expect.stringContaining('정밀편집 결과')});
 await expect(submit).toHaveCount(0);
});

test('recovered detail page is reportable without a new generation or a payment',async({page})=>{
 test.skip(process.env.VITE_AIADCAST_RELEASE_CHANNEL!=='image-first'&&process.env.VITE_AIADCAST_DETAIL_PAGE!=='on','Detail page not enabled');
 const writes:string[]=[];
 page.on('request',r=>{if(r.method()==='POST'&&r.url().includes('/api/'))writes.push(new URL(r.url()).pathname);});
 await page.route('**/api/status',route=>route.fulfill({json:fixtureStatus}));
 await page.route('**/api/detail-pages/plans**',route=>route.fulfill({json:{requestId:id,state:'completed',charged:false,credits:5,page:pageFixture}}));
 let body:Record<string,string>|undefined;
 await page.route('**/api/membership/records/cases',r=>{
  body=r.request().postDataJSON();return r.fulfill({json:{caseId:'20261215-0013'}});
 });
 await page.goto('/#detail-page?restore='+id);
 await page.getByRole('button',{name:/제작 결과 다시 열기/}).click();
 const report=page.locator('.dcs .ai-safety-report');
 await report.locator('summary').click();
 await report.getByRole('button',{name:'신고하기'}).click();
 await expect(report.getByRole('status')).toContainText('20261215-0013');
 expect(body).toEqual({category:'complaint',requestId:expect.any(String),description:'[AI 결과 신고] · 상세페이지 · '+id+' · 부적절한 내용'});
 expect(writes).toEqual(['/api/membership/records/cases']);
});
