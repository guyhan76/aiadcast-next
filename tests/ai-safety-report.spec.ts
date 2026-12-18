import {expect,test} from '@playwright/test';
import {mockSession,protectedScreen} from './helpers/authenticated-session';

// Mock all API requests by default. No real reports, generation, or payments.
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
