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

test('an app that lists only credits_100 sells it and buys it by that id',async({page})=>{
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

type PlanState = {product:string;state:string;autoRenew:boolean;expiresAt:string;credits?:number;creditsUntil?:string};
async function planCheckout(page:Page, initial:PlanState|null, response:'purchase'|'elsewhere'='purchase') {
  const account='e'.repeat(64),server={plan:initial,verified:[] as unknown[],oneTime:0};
  await protectedScreen(page,mockSession('monthly-plan-member'));
  await page.route('**/api/checkout/play/account',route=>route.fulfill({json:{enabled:true,accountId:account,policyAccountId:account}}));
  await page.route('**/api/checkout/play/verify',route=>{server.oneTime++;return route.abort();});
  await page.route('**/api/membership/subscription',route=>route.fulfill({json:{subscription:server.plan}}));
  await page.route('**/api/membership/subscription/verify',route=>{
    server.verified.push(route.request().postDataJSON());
    server.plan={product:'plan_business',state:'active',autoRenew:true,expiresAt:'2027-01-25T03:00:00.000Z'};
    return route.fulfill({json:{state:'paid',grantedCredits:250,balance:350,subscription:server.plan}});
  });
  await page.addInitScript(({account,response})=>{
    localStorage.setItem('aiadcast.ui-language','ko');
    const sent:object[]=[];
    Object.assign(window,{playRequests:sent,__AIADCAST_NATIVE_VERSION__:{versionName:'0.2.140',versionCode:140,packageName:'com.selluplabs.aiadcast.next'},
      AiadcastNative:{postMessage:(message:string)=>{
        const request=JSON.parse(message),emit=(detail:object)=>window.dispatchEvent(new CustomEvent('aiadcast-play',{detail}));
        const sendCatalog=()=>emit({type:'catalog',products:[{id:'topup_50',price:'₩21,900'},{id:'topup_100',price:'₩41,900'},{id:'topup_250',price:'₩94,500'},{id:'topup_500',price:'₩169,000'}],
          plans:[{id:'plan_basic',price:'₩39,800'},{id:'plan_business',price:'₩89,500'},{id:'plan_ultra',price:'₩159,000'},{id:'unknown',price:'₩1'}]});
        if(request.type==='play-catalog'){if((window as unknown as {holdCatalog?:boolean}).holdCatalog)Object.assign(window,{sendCatalog});else sendCatalog();}
        if(request.type==='play-subscribe'){sent.push(request);emit(response==='purchase'?{type:'purchase',kind:'subscription',account,token:'plan-token'}:{type:'plan-elsewhere'});}
      }}});
  },{account,response});
  await page.goto('/#checkout');
  return {server,account,requests:()=>page.evaluate(()=>(window as unknown as {playRequests:object[]}).playRequests)};
}
const businessPlan=(page:Page)=>page.locator('.checkout-packs').getByRole('radio',{name:/비즈니스/});
const consentTo=(page:Page)=>page.getByLabel('매월 자동 결제·금액·크레딧 기한·환불 조건 확인');

test('a new member subscribes to a monthly plan after seeing price, renewal and cancellation terms',async({page})=>{
  const f=await planCheckout(page,null);
  await expect(page.locator('.checkout-packs').getByRole('radio')).toHaveCount(3);
  await expect(page.locator('.checkout-packs strong')).toHaveText(['베이직','비즈니스','울트라']);
  await expect(page.locator('.plan-terms')).toContainText('매월 자동으로 결제');
  await expect(page.locator('.plan-terms')).toContainText('언제든 해지');
  await expect(page.locator('.plan-terms')).toContainText('다 쓰지 못한 월 크레딧은 다음 결제일에 사라집니다');
  await expect(page.locator('.plan-terms')).toContainText('따로 추가한 크레딧은 사라지지 않습니다');
  await expect(page.locator('.plan-card')).toHaveCount(0);
  await businessPlan(page).check();
  const pay=page.getByRole('button',{name:'월 ₩89,500 정기 결제'});
  await expect(pay).toBeDisabled();await consentTo(page).check();await pay.click();
  await expect(page.getByRole('status').filter({hasText:'잔액 350 크레딧'})).toBeVisible();
  expect(await f.requests()).toEqual([{type:'play-subscribe',product:'plan_business',account:f.account,current:''}]);
  expect(f.server.verified).toEqual([{token:'plan-token'}]);expect(f.server.oneTime).toBe(0);
  await expect(page.locator('.plan-card')).toContainText('다음 결제일 2027년 1월 25일');
  await expect(page.locator('.plan-card').getByRole('link')).toHaveAttribute('href','https://play.google.com/store/account/subscriptions?sku=plan_business&package=com.selluplabs.aiadcast.next');
  await expect(page.getByRole('button',{name:'이용 중인 요금제'})).toBeDisabled();
  await page.getByRole('button',{name:'크레딧 추가',exact:true}).click();
  await expect(page.getByRole('button',{name:'₩94,500 · Google Play 결제'})).toBeVisible();
  await expect(page.locator('.plan-terms')).toHaveCount(0);
});

test('a plan change explains when money moves and names the plan it replaces',async({page})=>{
  const f=await planCheckout(page,{product:'plan_business',state:'active',autoRenew:true,expiresAt:'2027-01-25T03:00:00.000Z',credits:70,creditsUntil:'2027-01-25T03:00:00.000Z'},'elsewhere');
  await expect(page.locator('.plan-card')).toContainText('비즈니스 월 요금제');
  await expect(page.locator('.plan-card')).toContainText('남은 월 크레딧 70개 · 2027년 1월 25일 결제일 전까지 사용');
  await expect(page.locator('.plan-current')).toHaveCount(1);
  await page.locator('.checkout-packs').getByRole('radio',{name:/베이직/}).check();
  await expect(page.locator('.plan-change')).toContainText('지금은 결제되지 않습니다. 다음 결제일(2027년 1월 25일)부터');
  await page.locator('.checkout-packs').getByRole('radio',{name:/울트라/}).check();
  await expect(page.locator('.plan-change')).toContainText('지금 ₩159,000이 결제되고 500크레딧이 바로');
  await expect(page.locator('.plan-change')).toContainText('지금 남은 월 크레딧도 그날까지 쓸 수 있습니다');
  await consentTo(page).check();await page.getByRole('button',{name:'월 ₩159,000 정기 결제'}).click();
  expect(await f.requests()).toEqual([expect.objectContaining({product:'plan_ultra',current:'plan_business'})]);
  await expect(page.getByRole('status').filter({hasText:'처음 결제한 Google 계정'})).toBeVisible();
});

test('a failed renewal asks for a payment method and cannot open a second plan',async({page})=>{
  const f=await planCheckout(page,{product:'plan_basic',state:'hold',autoRenew:true,expiresAt:'2026-12-20T03:00:00.000Z'});
  await expect(page.locator('.plan-card').getByRole('alert')).toContainText('이번 달 결제가 되지 않았습니다');
  await businessPlan(page).check();
  await expect(consentTo(page)).toBeDisabled();await expect(page.getByRole('button',{name:'월 ₩89,500 정기 결제'})).toBeDisabled();
  f.server.plan={product:'plan_basic',state:'canceled',autoRenew:false,expiresAt:'2027-01-20T03:00:00.000Z'};
  await page.evaluate(()=>document.dispatchEvent(new Event('visibilitychange')));
  await expect(page.locator('.plan-card')).toContainText('2027년 1월 20일부터 결제되지 않습니다');
  await expect(page.locator('.plan-card').getByRole('link')).toHaveText('Google Play에서 다시 켜기');
});

test('a plan restarted in the Play Store app is claimed quietly',async({page})=>{
  const f=await planCheckout(page,null);
  await expect(businessPlan(page)).toBeVisible();
  await page.evaluate(()=>window.dispatchEvent(new CustomEvent('aiadcast-play',{detail:{type:'purchase',kind:'subscription',account:'',token:'restarted-token'}})));
  await expect(page.locator('.plan-card')).toContainText('비즈니스 월 요금제');
  expect(f.server.verified).toEqual([{token:'restarted-token'}]);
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

test('remembered plan prices open the plans screen at once, and subscribing waits for the live price',async({page})=>{
  await page.addInitScript(()=>{
    const save=window.localStorage;
    if(!save.getItem('aiadcast.play-catalog'))save.setItem('aiadcast.play-catalog',JSON.stringify([{id:'topup_100',price:'₩41,900'},{id:'plan_basic',price:'₩39,000'},{id:'plan_business',price:'₩89,000'},{id:'plan_ultra',price:'₩158,000'}]));
    Object.assign(window,{holdCatalog:true});
  });
  const f=await planCheckout(page,null);
  await expect(page.getByRole('heading',{name:'요금제와 크레딧'})).toBeVisible();
  await expect(page.locator('.offer-amount')).toHaveText(['₩39,000 / 월','₩89,000 / 월','₩158,000 / 월']);
  await businessPlan(page).check();
  await expect(consentTo(page)).toBeDisabled();await expect(page.getByRole('button',{name:'월 ₩89,000 정기 결제'})).toBeDisabled();
  await page.evaluate(()=>(window as unknown as {sendCatalog:()=>void}).sendCatalog());
  await expect(page.locator('.offer-amount')).toHaveText(['₩39,800 / 월','₩89,500 / 월','₩159,000 / 월']);
  await consentTo(page).check();await expect(page.getByRole('button',{name:'월 ₩89,500 정기 결제'})).toBeEnabled();
  expect(await f.requests()).toEqual([]);
});
