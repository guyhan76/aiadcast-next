import {test,expect,type Page} from '@playwright/test';
import {mockSession,protectedScreen} from './helpers/authenticated-session';

test('store build shows Play KRW prices, restores interrupted payments, and never opens web checkout',async({page})=>{
  await protectedScreen(page,mockSession('play-member'));
  let verifications=0,webOrders=0,receipts=0;
  await page.route('**/api/membership/records/receipt-seen',r=>{expect(r.request().postDataJSON()).toEqual({orderNo:'GPA.test'});receipts++;return r.fulfill({json:{deadline:'2026-11-25T14:59:59.999Z'}});});
  const account='a'.repeat(64),policyAccount='b'.repeat(64);
  await page.route('**/api/checkout/play/account',route=>route.fulfill({json:{enabled:true,accountId:account,policyAccountId:policyAccount}}));
  await page.route('**/api/checkout/play/verify',route=>{
    expect(route.request().postDataJSON()).toEqual({token:'play-test-token'});
    verifications++;
    return route.fulfill({json:{state:'paid',balance:100,grantedCredits:100,policyReceipt:{orderNo:'GPA.test',ads:10,paid:'9900000000000',currency:'KRW',purchasedAt:'2026-11-18T03:00:00Z'}}});
  });
  await page.route('**/api/checkout/orders',route=>{webOrders++;return route.abort();});
  await page.addInitScript(id=>{
    localStorage.setItem('aiadcast.ui-language','ko');
    Object.assign(window,{__AIADCAST_NATIVE_VERSION__:{versionName:'0.2.110',versionCode:112,packageName:'com.selluplabs.aiadcast.next'},
      AiadcastNative:{postMessage:(message:string)=>{
        const req=JSON.parse(message);
        const emit=(detail:object)=>window.dispatchEvent(new CustomEvent('aiadcast-play',{detail}));
        if(req.type==='play-catalog')emit({type:'catalog',products:[
          {id:'topup_500',price:'₩149,900'}, {id:'topup_250',price:'₩79,500'},
          {id:'topup_100',price:'₩33,900'}, {id:'topup_50',price:'₩18,000'}
        ]});
        if(req.type==='play-buy'){if(req.account!==id||req.product!=='topup_100')throw Error('Unexpected purchase');
          sessionStorage.setItem('pending-play','yes');emit({type:'pending',account:id});}
        if(req.type==='play-restore'&&sessionStorage.getItem('ready-play')){
          emit({type:'purchase',account:id,token:'play-test-token'});
        }
      }}});
  },policyAccount);
  await page.goto('/#checkout');
  await expect(page.getByRole('button',{name:/^(월간|연간)$/})).toHaveCount(0);
  const packs=page.locator('.checkout-packs');
  await expect(packs.getByRole('radio')).toHaveCount(4);
  await expect(packs.locator('strong')).toHaveText(['50크레딧','100크레딧','250크레딧','500크레딧']);
  const hundred=packs.locator('input[value="credits-v3-100"]');
  await expect(hundred).toBeChecked();
  const pay=page.getByRole('button',{name:'₩33,900 · Google Play 결제'});
  const consent=page.getByLabel('수량·금액·환불 조건 확인');
  await expect(pay).toBeDisabled();
  await consent.check();
  await expect(pay).toBeEnabled();
  const larger=packs.locator('label').filter({hasText:'250크레딧'});
  await expect(larger).toContainText('₩79,500');
  await larger.getByRole('radio').check();
  await expect(consent).not.toBeChecked();
  await expect(page.getByRole('button',{name:'₩79,500 · Google Play 결제'})).toBeDisabled();
  await hundred.check();
  await expect(pay).toBeDisabled();
  await consent.check();
  await pay.click();
  await expect(page.getByRole('status').filter({hasText:'결제 대기 중'})).toBeVisible();
  expect(verifications).toBe(0);
  await page.evaluate(()=>{if(!sessionStorage.getItem('pending-play'))throw Error('Missing pending purchase');sessionStorage.setItem('ready-play','yes');});
  await page.reload();
  await expect(page.getByRole('status').filter({hasText:'잔액 100 크레딧'})).toBeVisible();
  await expect(page.getByText('단순 변심 환불 신청 마감',{exact:true})).toBeVisible();expect(receipts).toBeGreaterThan(0);
  expect(verifications).toBeGreaterThan(0);expect(webOrders).toBe(0);
  await expect(page.getByText(/USD|표시 통화/)).toHaveCount(0);
});

test('an open wallet replaces an older read when Play restores a paid purchase',async({page})=>{
  await protectedScreen(page,mockSession('play-wallet-member'));
  const account='a'.repeat(64);
  await page.route('**/api/checkout/play/account',route=>route.fulfill({json:{enabled:true,accountId:account}}));
  await page.addInitScript(()=>{
    localStorage.setItem('aiadcast.ui-language','ko');
    Object.assign(window,{
      __AIADCAST_NATIVE_VERSION__:{versionName:'0.2.113',versionCode:115,packageName:'com.selluplabs.aiadcast.next'},
      AiadcastNative:{postMessage:(message:string)=>{
        if(JSON.parse(message).type==='play-restore')document.documentElement.dataset.playReady='yes';
      }},
    });
  });
  const wallet=(credits:number)=>({wallet:{kind:'customer-ads',available:0,reserved:0,credits:{available:credits,reserved:0}},sales:[],orders:[],grants:[]});
  let walletReads=0,verifications=0;
  let finishOldRead!:()=>void;
  const oldRead=new Promise<void>(done=>{finishOldRead=done;});
  await page.route('**/api/account/credits',async route=>{
    if(++walletReads===1){
      await oldRead;
      await route.fulfill({json:wallet(10)}).catch(()=>{ /* The pre-purchase request was aborted. */ });
      return;
    }
    await route.fulfill({json:wallet(190)});
  });
  await page.route('**/api/checkout/play/verify',route=>{
    expect(route.request().postDataJSON()).toEqual({token:'retired-pack-receipt'});
    verifications++;
    return route.fulfill({json:{state:'paid',grantedCredits:180,balance:190}});
  });
  try{
    await page.goto('/#credits');
    await expect.poll(()=>walletReads).toBe(1);
    await page.waitForFunction(()=>document.documentElement.dataset.playReady==='yes');
    await page.evaluate(id=>{
      const emit=(detail:object)=>window.dispatchEvent(new CustomEvent('aiadcast-play',{detail}));
      emit({type:'pending',account:id});
      emit({type:'purchase',account:'other-account',token:'other-receipt'});
      emit({type:'purchase',account:id,token:'retired-pack-receipt'});
      emit({type:'purchase',account:id,token:'retired-pack-receipt'});
    },account);
    const balance=page.locator('.credit-summary dd');
    await expect(balance).toHaveText('190 크레딧');
    finishOldRead();
    await expect(balance).toHaveText('190 크레딧');
    expect(walletReads).toBe(2);
    expect(verifications).toBe(1);
  }finally{finishOldRead();}
});

async function interruptedCheckout(page: Page) {
  const member = mockSession('member-with-interrupted-purchase');
  const account = 'd'.repeat(64);
  await protectedScreen(page, member);
  await page.route('**/api/checkout/play/account', route => route.fulfill({
    json: {enabled: true, accountId: account, policyAccountId: account}
  }));
  await page.addInitScript(account => {
    localStorage.setItem('aiadcast.ui-language', 'ko');
    Object.assign(window, {
      __AIADCAST_NATIVE_VERSION__: {versionName: '0.2.113', versionCode: 115, packageName: 'com.selluplabs.aiadcast.next'},
      AiadcastNative: {postMessage(message: string) {
        const request = JSON.parse(message);
        const emit = (detail: object) => window.dispatchEvent(new CustomEvent('aiadcast-play', {detail}));
        if (request.type === 'play-catalog') emit({type: 'catalog', products: [{id: 'topup_50', price: '₩18,000'}]});
        // The server consumed the purchase, so Play has nothing left to restore.
        if (request.type === 'play-restore') {
          const ui = document.documentElement.dataset;
          ui.restores = String(Number(ui.restores || 0) + 1);
          if (request.requestId) ui.restoreRequest = request.requestId;
        }
        if (request.type === 'play-buy') {
          const ui = document.documentElement.dataset;
          ui.buys = String(Number(ui.buys || 0) + 1);
          emit({type: 'purchase', account, token: 'interrupted-play-receipt'});
        }
      }}
    });
  }, account);
  return member;
}

async function buySmallestPack(page: Page) {
  await page.goto('/#checkout');
  await expect(page.locator('html')).toHaveAttribute('data-restores', /[1-9]/);
  await expect(page.locator('input[value="credits-v3-100"]')).toBeDisabled();
  await expect(page.getByLabel('수량·금액·환불 조건 확인')).toBeDisabled();
  await page.locator('input[value="credits-v3-50"]').check();
  await page.getByLabel('수량·금액·환불 조건 확인').check();
  await page.getByRole('button', {name: '₩18,000 · Google Play 결제'}).click();
}

test('retry confirms a consumed purchase after the verification response is lost', async ({page}) => {
  const member = await interruptedCheckout(page);
  let requests = 0;
  await page.route('**/api/checkout/play/verify', async route => {
    expect(route.request().headers().authorization).toBe('Bearer ' + member.token);
    expect(route.request().postDataJSON()).toEqual({token: 'interrupted-play-receipt'});
    if (++requests === 1) return route.abort('connectionreset');
    return route.fulfill({json: {state: 'paid', balance: 50, grantedCredits: 50}});
  });
  await buySmallestPack(page);
  await expect(page.getByRole('status').filter({hasText: '구매 확인이 지연'})).toBeVisible();
  await page.getByRole('button', {name: '구매 내역 다시 확인'}).click();
  await expect(page.getByRole('status').filter({hasText: '잔액 50 크레딧'})).toBeVisible();
  const before = await page.locator('html').getAttribute('data-restores');
  await page.evaluate(() => window.dispatchEvent(new Event('online')));
  await expect.poll(() => page.locator('html').getAttribute('data-restores')).not.toBe(before);
  expect(requests).toBe(2);
  await expect(page.locator('html')).toHaveAttribute('data-buys', '1');
});

test('another signed-in member never retries a previous member’s interrupted purchase', async ({page}) => {
  const first = await interruptedCheckout(page);
  const second = mockSession('member-after-account-switch', 'member', 'b');
  const owners: string[] = [];
  await page.route('**/api/auth/session', route => route.fulfill({json: {
    user: route.request().headers().authorization === 'Bearer ' + second.token ? second.user : first.user
  }}));
  await page.route('**/api/checkout/play/verify', route => {
    owners.push(route.request().headers().authorization);
    return route.abort('connectionreset');
  });
  await buySmallestPack(page);
  await expect(page.getByRole('status').filter({hasText: '구매 확인이 지연'})).toBeVisible();
  const before = await page.locator('html').getAttribute('data-restores');
  await page.evaluate(session => {
    sessionStorage.setItem('aiadcast.beta-session', JSON.stringify(session));
    window.dispatchEvent(new CustomEvent('aiadcast-session-change', {detail: {returnPage: 'checkout'}}));
  }, second);
  await expect.poll(() => page.locator('html').getAttribute('data-restores')).not.toBe(before);
  expect(owners).toEqual(['Bearer ' + first.token]);
});

test('a refused receipt is not replayed on reconnect', async ({page}) => {
  await interruptedCheckout(page);
  let requests = 0;
  await page.route('**/api/checkout/play/verify', route => {
    requests++;
    return route.fulfill({status: 409, json: {error: {code: 'PLAY_PURCHASE_NOT_ELIGIBLE'}}});
  });
  await buySmallestPack(page);
  await expect(page.getByRole('status').filter({hasText: '구매 계정과 주문 상태'})).toBeVisible();
  const before = await page.locator('html').getAttribute('data-restores');
  await page.evaluate(() => window.dispatchEvent(new Event('online')));
  await expect.poll(() => page.locator('html').getAttribute('data-restores')).not.toBe(before);
  expect(requests).toBe(1);
});

async function manualRestore(page: Page) {
  const button = page.getByRole('button', {name: '구매 내역 다시 확인'});
  const root = page.locator('html');
  const previous = await root.getAttribute('data-restore-request');
  await button.click();
  await expect(root).toHaveAttribute('data-restore-request', /.+/);
  await expect.poll(() => root.getAttribute('data-restore-request')).not.toBe(previous);
  await expect(button).toBeDisabled();
  return (await root.getAttribute('data-restore-request'))!;
}

async function restoreReply(page: Page, requestId: string, ok: boolean) {
  await page.evaluate(detail => window.dispatchEvent(new CustomEvent('aiadcast-play', {detail})),
    {type: 'restore-result', requestId, ok});
}

test('manual restore distinguishes a failed lookup from an empty account and ignores late replies', async ({page}) => {
  await interruptedCheckout(page);
  await page.goto('/#checkout');
  await expect(page.locator('html')).toHaveAttribute('data-restores', /[1-9]/);
  const status = page.locator('.checkout-page [role=status]');
  await expect(status).toHaveCount(0);
  const first = await manualRestore(page);
  await restoreReply(page, first, false);
  await expect(status).toContainText('구매 내역을 확인하지 못했습니다');
  const second = await manualRestore(page);
  await restoreReply(page, first, true);
  await expect(status).toContainText('구매 내역을 확인하고 있습니다');
  await page.evaluate(() => window.dispatchEvent(new CustomEvent('aiadcast-play', {
    detail: {type: 'pending', account: 'another-account'}
  })));
  await restoreReply(page, second, true);
  await expect(status).toHaveText('새로 복원할 구매가 없습니다.');
  await expect(page.getByRole('link', {name: '내 이용권 보기'})).toHaveAttribute('href', '#credits');
  await expect(page.locator('html')).not.toHaveAttribute('data-buys', /.+/);
});

test('a completed restore lookup preserves the matching purchase status', async ({page}) => {
  await interruptedCheckout(page);
  await page.goto('/#checkout');
  const requestId = await manualRestore(page);
  await page.evaluate(() => window.dispatchEvent(new CustomEvent('aiadcast-play', {
    detail: {type: 'pending', account: 'd'.repeat(64)}
  })));
  await restoreReply(page, requestId, true);
  await expect(page.locator('.checkout-page [role=status]')).toContainText('결제 대기 중');
});

test('a silent native restore releases the retry button without claiming an empty account', async ({page}) => {
  await interruptedCheckout(page);
  await page.goto('/#checkout');
  await expect(page.locator('html')).toHaveAttribute('data-restores', /[1-9]/);
  await page.clock.install();
  const requestId = await manualRestore(page);
  await page.clock.fastForward(21000);
  const status = page.locator('.checkout-page [role=status]');
  await expect(status).toContainText('구매 내역을 확인하지 못했습니다');
  await expect(page.getByRole('button', {name: '구매 내역 다시 확인'})).toBeEnabled();
  await restoreReply(page, requestId, true);
  await expect(status).toContainText('구매 내역을 확인하지 못했습니다');
});

test('build 124 sells only its catalog product credits_100 and buys it by that id',async({page})=>{
  await protectedScreen(page,mockSession('play-legacy-member'));
  const policyAccount='b'.repeat(64);
  await page.route('**/api/checkout/play/account',route=>route.fulfill({json:{enabled:true,accountId:'a'.repeat(64),policyAccountId:policyAccount}}));
  await page.addInitScript(id=>{
    localStorage.setItem('aiadcast.ui-language','ko');
    Object.assign(window,{__AIADCAST_NATIVE_VERSION__:{versionName:'0.2.122',versionCode:124,packageName:'com.selluplabs.aiadcast.next'},
      AiadcastNative:{postMessage:(message:string)=>{
        const req=JSON.parse(message);
        const emit=(detail:object)=>window.dispatchEvent(new CustomEvent('aiadcast-play',{detail}));
        if(req.type==='play-catalog')emit({type:'catalog',products:[{id:'credits_30',price:'₩9,900'},{id:'credits_100',price:'₩29,000'}]});
        if(req.type==='play-buy'){document.documentElement.dataset.bought=req.product+'|'+(req.account===id);emit({type:'pending',account:id});}
      }}});
  },policyAccount);
  await page.goto('/#checkout');
  const packs=page.locator('.checkout-packs');
  await expect(packs.locator('label').filter({hasText:'100크레딧'})).toContainText('₩29,000');
  await expect(packs.locator('label').filter({has:page.locator('input[value="credits-v3-50"]')})).toContainText('준비 중');
  await expect(packs.locator('input[value="credits-v3-250"]')).toBeDisabled();
  await page.getByLabel('수량·금액·환불 조건 확인').check();
  await page.getByRole('button',{name:'₩29,000 · Google Play 결제'}).click();
  await expect(page.locator('html')).toHaveAttribute('data-bought','credits_100|true');
});

test('prices are ready when checkout opens, and buying waits for the live catalog',async({page})=>{
  await protectedScreen(page,mockSession('play-instant-member'));
  const account='a'.repeat(64);
  await page.route('**/api/checkout/play/account',route=>route.fulfill({json:{enabled:true,accountId:account,policyAccountId:account}}));
  await page.addInitScript(()=>{
    localStorage.setItem('aiadcast.ui-language','ko');
    Object.assign(window,{__AIADCAST_NATIVE_VERSION__:{versionName:'0.2.128',versionCode:130,packageName:'com.selluplabs.aiadcast.next'},
      AiadcastNative:{postMessage:(message:string)=>{
        if(JSON.parse(message).type==='play-catalog'){const ui=document.documentElement.dataset;ui.catalogs=String(Number(ui.catalogs||0)+1);}
      }}});
  });
  const reply=(prices:string[])=>page.evaluate(prices=>window.dispatchEvent(new CustomEvent('aiadcast-play',{detail:{type:'catalog',
    products:[50,100,250,500].map((credits,i)=>({id:'topup_'+credits,price:prices[i]}))}})),prices);
  const packs=page.locator('.checkout-packs'),amounts=packs.locator('.offer-amount');
  const consent=page.getByLabel('수량·금액·환불 조건 확인');

  // First run, opened straight on checkout: a neutral placeholder, never "준비 중".
  await page.goto('/#checkout');
  await expect(packs.getByRole('img',{name:'가격 불러오는 중'})).toHaveCount(4);
  await expect(page.getByText(/준비 중|결제 연결 확인 중/)).toHaveCount(0);
  await expect(consent).toBeDisabled();

  // Later run: the app asks for prices before checkout opens and shows the last known ones at once.
  await reply(['₩18,000','₩33,900','₩79,500','₩149,900']);
  await expect(amounts).toHaveText(['₩18,000','₩33,900','₩79,500','₩149,900']);
  await page.goto('/#credits');
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('data-catalogs','1');
  await page.evaluate(()=>{location.hash='checkout';});
  await expect(page.locator('html')).toHaveAttribute('data-catalogs','2');
  await expect(amounts).toHaveText(['₩18,000','₩33,900','₩79,500','₩149,900']);
  await expect(page.getByRole('button',{name:'₩33,900 · Google Play 결제'})).toBeDisabled();
  await expect(consent).toBeDisabled();

  // A changed price replaces the remembered one before the member can agree or pay.
  await reply(['₩21,900','₩41,900','₩94,500','₩169,000']);
  await expect(amounts).toHaveText(['₩21,900','₩41,900','₩94,500','₩169,000']);
  await consent.check();
  await expect(page.getByRole('button',{name:'₩41,900 · Google Play 결제'})).toBeEnabled();
});
