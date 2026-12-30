import {test,expect} from '@playwright/test';
import {protectedScreen,mockSession} from './helpers/authenticated-session';
import {openWorkspaceMenu} from './helpers/workspace-menu';
test.beforeEach(async({page})=>{await page.addInitScript(()=>localStorage.setItem('aiadcast.ui-language','ko'));await protectedScreen(page,mockSession('pricing-test'));});
test('the pricing menu lists the monthly plans and the one credit pack on sale and leads to the buying guide',async({page})=>{
 await page.goto('/#home');await openWorkspaceMenu(page);
 await page.getByRole('button',{name:'이용 요금',exact:true}).click();
 const dialog=page.getByRole('dialog',{name:'이용 요금'});
 await expect(dialog.locator('.credit-prices b')).toHaveText(['₩39,800 / 월','₩89,500 / 월','₩159,000 / 월','₩44,000']);
 await expect(dialog.getByRole('radio')).toHaveCount(0);
 await dialog.getByRole('link',{name:'크레딧 사는 방법'}).click();
 await expect(page).toHaveURL(/#checkout$/);
});

test('mobile plans tab shows the same prices as the app',async({page})=>{
 await page.setViewportSize({width:360,height:800});
 await page.route('**/api/account/capabilities',r=>r.fulfill({json:{email:{enabled:false},checkout:{enabled:false,test:true,currency:'KRW'}}}));
 await page.goto('/#home');
 const nav=page.getByRole('navigation',{name:'모바일 메뉴'});
 await expect(nav.getByRole('link')).toHaveText(['홈','내 프로젝트','이용권 안내','사용 안내']);
 const plans=nav.getByRole('link',{name:'이용권 안내'});
 await plans.click();
 await expect(plans).toHaveAttribute('aria-current','page');
 await expect(page.locator('.checkout-page .credit-prices b')).toHaveText(['₩39,800 / 월','₩89,500 / 월','₩159,000 / 월','₩44,000']);
 expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
});
