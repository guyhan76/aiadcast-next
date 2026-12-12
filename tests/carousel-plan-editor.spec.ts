import {test,expect,type Page} from '@playwright/test';

test.use({baseURL:'http://127.0.0.1:5180'});
async function fixture(page:Page){
  await page.route('**/api/**',route=>route.abort());
  await page.goto('/tests/fixtures/carousel-plan-editor.html?lang=ko');
  await expect(page.getByTestId('validation')).toHaveText('valid · bound · editing');
}
async function state(page:Page){return JSON.parse(await page.getByTestId('plan-state').textContent()??'{}');}

test('v3 reviews the exact original by hash, edits its crop, and restores the same source-bound plan',async({page},testInfo)=>{
  await fixture(page);
  const card=page.getByRole('region',{name:'2번 카드 구성',exact:true}),preview=card.getByRole('img',{name:'2번 카드 원본 사진 3',exact:true});
  await card.getByText('장면·사진 자세히',{exact:true}).click();
  await expect(preview).toHaveAttribute('viewBox','80 330 640 210');
  const photos=JSON.parse(await page.getByTestId('photo-state').textContent()??'[]');
  await expect(preview.locator('image')).toHaveAttribute('href',photos[2].data);
  await expect(card.getByText('전후 사진은 이 범위를 그대로 넣습니다.',{exact:true})).toBeVisible();
  await page.getByRole('region',{name:'1번 카드 구성',exact:true}).getByText('장면·사진 자세히',{exact:true}).click();
  await expect(page.getByRole('region',{name:'1번 카드 구성',exact:true}).getByRole('img',{name:'참조 사진 1',exact:true})).toHaveAttribute('src',photos[0].data);
  const before=await state(page);
  await card.getByText('사진 범위 조정',{exact:true}).click();
  await card.getByRole('slider',{name:'왼쪽 위치',exact:true}).focus();
  await page.keyboard.press('End');
  await expect(preview).toHaveAttribute('viewBox','160 330 640 210');
  const after=await state(page);
  expect(after.cards[1].protectedRegions[0]).toEqual({...before.cards[1].protectedRegions[0],crop:{x:200,y:550,width:800,height:350}});
  expect(after.cards[1].primarySkill).toBe(before.cards[1].primarySkill);
  await expect(page.getByTestId('validation')).toHaveText('valid · bound · editing');
  await page.getByRole('button',{name:'프로젝트 저장·다시 열기',exact:true}).click();
  await expect(page.getByTestId('validation')).toHaveText('valid · bound · restored');
  expect(await state(page)).toEqual(after);
  await expect(preview.locator('image')).toHaveAttribute('href',photos[2].data);
  await card.getByRole('button',{name:'사진 전체 사용',exact:true}).click();
  await expect(preview).toHaveAttribute('viewBox','0 0 800 600');
  await card.getByRole('slider',{name:'가로 범위',exact:true}).focus();await page.keyboard.press('Home');
  await card.getByRole('slider',{name:'왼쪽 위치',exact:true}).focus();await page.keyboard.press('End');
  expect((await state(page)).cards[1].protectedRegions[0].crop).toEqual({x:980,y:0,width:20,height:1000});
  await expect(page.getByTestId('validation')).toHaveText('valid · bound · restored');
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
  await card.getByRole('button',{name:'사진 전체 사용',exact:true}).click();
  await page.screenshot({path:testInfo.outputPath('carousel-original-review.png'),fullPage:true});
});

test('model choice stays optional, real staff has no replacement control, and busy locks all edits',async({page})=>{
  await fixture(page);
  const model=page.getByRole('region',{name:'1번 카드 구성',exact:true}),staff=page.getByRole('region',{name:'3번 카드 구성',exact:true});
  await expect(model.getByRole('combobox',{name:'광고 속 인물',exact:true})).not.toBeVisible();
  await model.getByText('장면·사진 자세히',{exact:true}).click();
  const choice=model.getByRole('combobox',{name:'광고 속 인물',exact:true});
  await expect(choice.locator('option')).toHaveText(['원본 인물 유지','새 광고 모델','인물 없이']);
  await expect(choice).toHaveValue('new');
  await choice.selectOption('none');await expect(choice).toBeVisible();await choice.selectOption('preserve');
  expect((await state(page)).cards[0].modelPolicy).toBe('preserve');
  await staff.getByText('장면·사진 자세히',{exact:true}).click();
  await expect(staff.getByRole('combobox',{name:'광고 속 인물',exact:true})).toHaveCount(0);
  expect((await state(page)).cards[2].modelPolicy).toBe('preserve');
  const editor=page.locator('.carousel-editor'),plan=await state(page);
  await expect(editor).not.toContainText(plan.cards[0].primarySkill);
  await page.getByRole('checkbox',{name:'작업 중',exact:true}).check();
  await expect(choice).toBeDisabled();await expect(model.getByRole('textbox',{name:'이미지에 넣을 문구',exact:true})).toBeDisabled();
});

test('legacy copy stays editable and quality or missing-source hints never claim visual verification',async({page})=>{
  await fixture(page);
  const modes=page.getByRole('combobox',{name:'구성 버전',exact:true});
  await modes.selectOption('v2');
  await expect(page.getByRole('textbox',{name:'짧은 설명',exact:true})).toHaveCount(4);
  await page.getByRole('textbox',{name:'짧은 설명',exact:true}).first().fill('이전 본문 수정');
  await page.getByRole('button',{name:'프로젝트 저장·다시 열기',exact:true}).click();
  await expect(page.getByTestId('validation')).toHaveText('valid · bound · restored');
  expect((await state(page)).cards[0].body).toBe('이전 본문 수정');
  await modes.selectOption('v1');
  await expect(page.getByRole('textbox',{name:'짧은 설명',exact:true})).toHaveCount(0);
  await expect(page.getByRole('textbox',{name:'이미지에 넣을 문구',exact:true}).first()).toHaveAttribute('maxlength','80');
  await page.getByRole('textbox',{name:'이미지에 넣을 문구',exact:true}).first().fill('이전 문구 수정');
  await page.getByRole('button',{name:'프로젝트 저장·다시 열기',exact:true}).click();
  await expect(page.getByTestId('validation')).toHaveText('valid · bound · restored');
  expect((await state(page)).cards[0].caption).toBe('이전 문구 수정');
  await modes.selectOption('repeated');
  await expect(page.getByText('비슷한 구성이 반복됩니다. 장면을 조정할 수 있어요.',{exact:true})).toBeVisible();
  await expect(page.getByRole('textbox',{name:'이미지에 넣을 문구',exact:true}).first()).toBeEnabled();
  await modes.selectOption('missing');
  await expect(page.getByText('이 구성에 연결된 원본 사진을 찾을 수 없어요. 사진을 다시 첨부해 주세요.',{exact:true})).toBeVisible();
  await expect(page.getByRole('region',{name:'2번 카드 구성',exact:true}).getByText('원본 사진 사용',{exact:true})).toHaveCount(0);
});
