import {test,expect,type Page} from '@playwright/test';

test.use({baseURL:'http://127.0.0.1:5180'});
type Body={requestId:string;action:string;cards:{caption:string;body:string}[]};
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

test('the review shows only copy, with scene settings folded into each card',async({page},testInfo)=>{
  await fixture(page,()=>({}));
  const first=page.getByRole('region',{name:'1번 카드 구성',exact:true});
  await expect(first.getByRole('textbox',{name:'이미지에 넣을 문구',exact:true})).toBeVisible();
  await expect(first.getByRole('textbox',{name:'장면',exact:true})).toBeHidden();
  await expect(page.getByRole('button',{name:'글 짧게 줄이기'})).toHaveCount(0);
  await expect(page.getByRole('button',{name:'↻ 다른 문구 보기',exact:true})).toHaveCount(1);
  await page.screenshot({path:testInfo.outputPath('simple-review.png'),fullPage:false});
  await first.getByText('장면·사진 자세히',{exact:true}).click();
  await expect(first.getByRole('textbox',{name:'장면',exact:true})).toBeVisible();
});

test('other opening lines apply on tap, keep the original selectable and can be undone',async({page},testInfo)=>{
  const requests=await fixture(page,()=>({options:[{caption:'새 첫 문구 A',angle:'궁금하게'},{caption:'새 첫 문구 B',angle:'혜택'},{caption:'새 첫 문구 C',angle:'입소문'}]}));
  const before=await state(page);
  await page.getByRole('button',{name:'↻ 다른 문구 보기',exact:true}).click();
  expect(requests[0].action).toBe('hook');
  const options=page.getByRole('radiogroup',{name:'첫 문구 고르기',exact:true});
  await expect(options.getByRole('radio')).toHaveCount(4);
  await options.getByRole('radio',{name:'새 첫 문구 B',exact:true}).click();
  expect((await state(page)).cards[0].caption).toBe('새 첫 문구 B');
  await expect(page.getByRole('status').filter({hasText:'첫 문구를 바꿨어요.'})).toBeVisible();
  await page.locator('.carousel-editor').screenshot({path:testInfo.outputPath('simple-hook.png')});
  await options.getByRole('radio',{name:'안내 문구 1',exact:true}).click();
  expect((await state(page)).cards[0].caption).toBe('안내 문구 1');
  await options.getByRole('radio',{name:'새 첫 문구 C',exact:true}).click();
  await page.getByRole('button',{name:'되돌리기',exact:true}).click();
  expect(await state(page)).toEqual(before);
  await page.getByRole('button',{name:'다른 문구 닫기',exact:true}).click();
  await expect(options).toHaveCount(0);
});

test('a failed suggestion leaves the copy untouched, and busy or legacy plans hide or lock the shortcut',async({page})=>{
  await page.route('**/api/**',route=>route.fulfill({status:502,contentType:'application/json',body:JSON.stringify({error:{code:'PROVIDER_INVALID_RESPONSE'}})}));
  await page.goto('/tests/fixtures/carousel-plan-editor.html?lang=ko');
  const before=await state(page);
  await page.getByRole('button',{name:'↻ 다른 문구 보기',exact:true}).click();
  await expect(page.getByRole('status').filter({hasText:'지금은 다른 문구를 못 만들었어요.'})).toBeVisible();
  expect(await state(page)).toEqual(before);
  await page.getByRole('checkbox',{name:'작업 중',exact:true}).check();
  await expect(page.getByRole('button',{name:'↻ 다른 문구 보기',exact:true})).toBeDisabled();
  await page.getByRole('checkbox',{name:'작업 중',exact:true}).uncheck();
  await page.getByRole('combobox',{name:'구성 버전'}).selectOption('v1');
  await expect(page.getByRole('button',{name:'↻ 다른 문구 보기',exact:true})).toHaveCount(0);
});
