import {test,expect,type Page} from '@playwright/test';

test.use({baseURL:'http://127.0.0.1:5180'});
type Body={requestId:string;action:string;locked?:number[];closingGoal?:string;cards:{caption:string;body:string}[]};
async function fixture(page:Page,reply:(body:Body)=>unknown){
  const requests:Body[]=[];
  await page.route('**/api/**',async route=>{
    const url=new URL(route.request().url());
    if(url.pathname!=='/api/assistant')return route.abort();
    const body=route.request().postDataJSON() as Body;requests.push(body);
    await route.fulfill({status:200,contentType:'application/json',body:JSON.stringify({kind:'carousel-rewrite',requestId:body.requestId,action:body.action,result:reply(body)})});
  });
  await page.goto('/tests/fixtures/carousel-plan-editor.html?lang=ko');
  await expect(page.getByTestId('validation')).toHaveText('valid · bound · editing');
  return requests;
}
const state=async(page:Page)=>JSON.parse(await page.getByTestId('plan-state').textContent()??'{}');

test('shorten protects cards the customer typed into and can be undone',async({page},testInfo)=>{
  const requests=await fixture(page,body=>({cards:body.cards.map((card,i)=>({caption:card.caption,body:'짧게 '+(i+1),changed:!body.locked?.includes(i)}))}));
  const second=page.getByRole('region',{name:'2번 카드 구성',exact:true});
  await second.getByRole('textbox',{name:'짧은 설명',exact:true}).fill('직접 고친 설명');
  await expect(second.getByText('내가 고친 장 · 그대로 둠',{exact:true})).toBeVisible();
  const before=await state(page);
  await page.getByRole('button',{name:'글 짧게 줄이기',exact:true}).click();
  await expect(page.getByRole('status').filter({hasText:'3장만 짧게 바꿨어요. 내가 고친 2장은 그대로 뒀어요.'})).toBeVisible();
  expect(requests[0].locked).toEqual([1]);
  const after=await state(page);
  expect(after.cards.map((c:{body:string})=>c.body)).toEqual(['짧게 1','직접 고친 설명','짧게 3','짧게 4']);
  expect(after.cards[0].primarySkill).toBe(before.cards[0].primarySkill);
  await expect(page.getByTestId('validation')).toHaveText('valid · bound · editing');
  await page.screenshot({path:testInfo.outputPath('quick-edit-shorten.png'),fullPage:false});
  await page.getByRole('button',{name:'되돌리기',exact:true}).click();
  expect(await state(page)).toEqual(before);
});

test('opening options apply on tap and the original stays selectable',async({page},testInfo)=>{
  await fixture(page,()=>({options:[{caption:'새 첫 문구 A',angle:'궁금하게 만들기'},{caption:'새 첫 문구 B',angle:'혜택 앞세우기'},{caption:'새 첫 문구 C',angle:'입소문 느낌'}]}));
  await page.getByRole('button',{name:'첫 문구 바꾸기',exact:true}).click();
  const options=page.getByRole('radiogroup',{name:'첫 문구 고르기',exact:true});
  await expect(options.getByRole('radio')).toHaveCount(4);
  await options.getByRole('radio',{name:/새 첫 문구 B/}).click();
  expect((await state(page)).cards[0].caption).toBe('새 첫 문구 B');
  await expect(options.getByRole('radio',{name:/새 첫 문구 B/})).toHaveAttribute('aria-checked','true');
  await page.screenshot({path:testInfo.outputPath('quick-edit-hook.png'),fullPage:false});
  await options.getByRole('radio',{name:/안내 문구 1/}).click();
  expect((await state(page)).cards[0].caption).toBe('안내 문구 1');
});

test('closing sheet previews before changing only the last card',async({page},testInfo)=>{
  const requests=await fixture(page,()=>({caption:'매장에 들러 직접 만나보기',body:'오전 8시~오후 7시'}));
  const before=await state(page);
  await page.getByRole('button',{name:'마지막 안내 바꾸기',exact:true}).click();
  const sheet=page.getByRole('dialog',{name:'마지막에 어떤 안내를 넣을까요?',exact:true});
  await expect(sheet.getByRole('button',{name:'이 안내로 바꾸기',exact:true})).toBeDisabled();
  await sheet.getByRole('button',{name:'매장 방문',exact:true}).click();
  await expect(sheet.getByText('매장에 들러 직접 만나보기',{exact:true})).toBeVisible();
  expect(requests[0].closingGoal).toBe('visit');
  expect(await state(page)).toEqual(before);
  await page.screenshot({path:testInfo.outputPath('quick-edit-closing.png'),fullPage:false});
  await sheet.getByRole('button',{name:'이 안내로 바꾸기',exact:true}).click();
  const after=await state(page);
  expect(after.cards.slice(0,3)).toEqual(before.cards.slice(0,3));
  expect(after.cards[3]).toMatchObject({purpose:'cta',caption:'매장에 들러 직접 만나보기',body:'오전 8시~오후 7시'});
  await expect(page.getByTestId('validation')).toHaveText('valid · bound · editing');
});

test('quick edits are hidden for the earliest plans and locked while busy',async({page})=>{
  await fixture(page,()=>({}));
  await page.getByRole('checkbox',{name:'작업 중',exact:true}).check();
  await expect(page.getByRole('button',{name:'글 짧게 줄이기',exact:true})).toBeDisabled();
  await page.getByRole('checkbox',{name:'작업 중',exact:true}).uncheck();
  await page.getByRole('combobox',{name:'구성 버전'}).selectOption('v1');
  await expect(page.getByRole('button',{name:'글 짧게 줄이기',exact:true})).toHaveCount(0);
});
