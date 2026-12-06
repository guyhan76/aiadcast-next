import {test,expect} from '@playwright/test';
import sharp from 'sharp';
import {protectedScreen,mockSession} from './helpers/authenticated-session';

test('feed motion is 4:5 and its draft survives navigation without overwriting Reels',async({page})=>{
  await protectedScreen(page,mockSession('feed-reels-draft-isolation'));
  await page.addInitScript(()=>localStorage.setItem('aiadcast.ui-language','ko'));
  await page.route('**/api/shortform/capability',r=>r.fulfill({json:{available:true}}));
  await page.goto('/#feed-motion');
  await expect(page.getByRole('heading',{name:'원페이지 모션 광고 만들기',exact:true})).toBeVisible();
  await expect(page.getByText('피드 광고 · 4:5 · 한 화면 모션',{exact:true})).toBeVisible();
  await expect(page.getByRole('group',{name:'숏폼 광고 유형',exact:true})).toHaveCount(0);
  await page.getByRole('textbox',{name:'제목',exact:true}).fill('피드 전용 보습 크림');
  const photo=await sharp({create:{width:320,height:240,channels:3,background:'#619ea1'}}).png().toBuffer();
  await page.getByLabel('사진·영상 첨부',{exact:true}).setInputFiles({name:'cosmetic.png',mimeType:'image/png',buffer:photo});
  await expect(page.getByRole('listitem',{name:'1번 장면',exact:true})).toContainText('cosmetic.png');
  await expect(page.getByLabel('회사 로고 첨부',{exact:true})).toBeEnabled();
  await page.getByLabel('회사 로고 첨부',{exact:true}).setInputFiles({name:'brand.png',mimeType:'image/png',buffer:photo});
  await expect(page.locator('.fm-logo')).toContainText('brand.png');
  const details=page.getByRole('textbox',{name:'강조할 내용',exact:true});
  await expect(details).toHaveAttribute('maxlength','2000');
  await details.fill('가볍고 촉촉한 수분 세럼\n히알루론산 함유\n산뜻한 사용감\n30ml\n29,000원');
  for(const name of ['그대로','천천히 확대','옆으로 이동','AI로 새 움직임 만들기','버튼 추가'])await expect(page.getByRole('button',{name,exact:true})).toHaveCount(0);
  await expect(page.getByRole('button',{name:/AI 광고 만들기/})).toBeVisible();
  for(const width of [320,360,400,768]){
    await page.setViewportSize({width,height:900});
    const bounds=await page.locator('.fm-heading').evaluate(el=>{const a=el.getBoundingClientRect(),b=document.querySelector('.carousel-media-tabs')!.getBoundingClientRect(),p=el.querySelector('p')!;return {gap:a.top-b.bottom,oneLine:p.getBoundingClientRect().height<=parseFloat(getComputedStyle(p).lineHeight)+1,overflow:document.documentElement.scrollWidth>innerWidth};});
    expect(bounds.gap).toBeGreaterThanOrEqual(16);expect(bounds.oneLine).toBe(true);expect(bounds.overflow).toBe(false);
  }
  await expect(page.getByText('입력한 구성과 자료는 이 기기에 자동 보관됩니다.',{exact:true})).toBeVisible();
  await page.goto('/#shortform');
  await expect(page.getByRole('heading',{name:'릴스·숏츠 광고 만들기',exact:true})).toBeVisible();
  await expect(page.getByRole('textbox',{name:'제목',exact:true})).toHaveValue('');
  await page.getByRole('textbox',{name:'제목',exact:true}).fill('릴스 전용 구성');
  await page.getByRole('button',{name:'장면 전환형 숏폼',exact:true}).click();
  await expect(page.getByRole('button',{name:'장면 전환형 숏폼',exact:true})).toHaveAttribute('aria-pressed','true');
  await page.goto('/#feed-motion');
  await expect(page.getByRole('textbox',{name:'제목',exact:true})).toHaveValue('피드 전용 보습 크림');
  await expect(page.getByRole('listitem',{name:'1번 장면',exact:true})).toContainText('cosmetic.png');
  await page.reload();
  await expect(page.getByRole('textbox',{name:'제목',exact:true})).toHaveValue('피드 전용 보습 크림');
  await expect(page.locator('.fm-logo')).toContainText('brand.png');
  await expect(page.getByRole('textbox',{name:'강조할 내용',exact:true})).toHaveValue('가볍고 촉촉한 수분 세럼\n히알루론산 함유\n산뜻한 사용감\n30ml\n29,000원');
  await page.goto('/#shortform');
  await expect(page.getByRole('textbox',{name:'제목',exact:true})).toHaveValue('릴스 전용 구성');
  await expect(page.getByRole('button',{name:'장면 전환형 숏폼',exact:true})).toHaveAttribute('aria-pressed','true');
});

test('Reels and Shorts show only two layouts while retaining AI video generation',async({page})=>{
  await protectedScreen(page,mockSession('two-simple-reels-layouts'));
  await page.addInitScript(()=>localStorage.setItem('aiadcast.ui-language','ko'));
  await page.goto('/#shortform');
  const modes=page.getByRole('group',{name:'숏폼 광고 유형',exact:true});
  await expect(modes.getByRole('button')).toHaveCount(2);
  await expect(modes.getByRole('button',{name:'원페이지 릴스',exact:true})).toHaveAttribute('aria-pressed','true');
  await modes.getByRole('button',{name:'장면 전환형 숏폼',exact:true}).click();
  await expect(modes.getByRole('button',{name:'장면 전환형 숏폼',exact:true})).toHaveAttribute('aria-pressed','true');
  await modes.getByRole('button',{name:'원페이지 릴스',exact:true}).click();
  await expect(modes.getByRole('button',{name:'원페이지 릴스',exact:true})).toHaveAttribute('aria-pressed','true');
  await page.getByRole('button',{name:'AI로 새 움직임 만들기',exact:true}).click();
  await expect(page).toHaveURL(/#video$/);
  await expect(page.getByRole('link',{name:'릴스·숏츠로 돌아가기',exact:true})).toHaveAttribute('href','#shortform');
});
