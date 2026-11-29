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
  const canvas=page.getByRole('img',{name:'피드 모션 미리보기',exact:true});
  await expect(canvas).toBeVisible();
  await expect(canvas).toHaveAttribute('width','720');
  await expect(canvas).toHaveAttribute('height','900');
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
  await expect(page.getByRole('img',{name:'피드 모션 미리보기',exact:true})).toBeVisible();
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

test('feed motion header has breathing room and a full-width description at narrow widths',async({page})=>{
  await protectedScreen(page,mockSession('feed-motion-header-spacing'));
  await page.addInitScript(()=>localStorage.setItem('aiadcast.ui-language','ko'));
  await page.route('**/api/shortform/capability',r=>r.fulfill({json:{available:true}}));
  await page.goto('/#feed-motion');
  const tabs=page.getByRole('navigation',{name:'피드 광고 형식',exact:true});
  const title=page.getByRole('heading',{name:'원페이지 모션 광고 만들기',exact:true});
  const reset=page.getByRole('button',{name:'새로 만들기',exact:true});
  const description=page.getByText('한 화면의 문구는 고정하고 사진·영상 영역만 움직입니다.',{exact:true});
  await expect(title).toBeVisible();
  await expect(tabs.getByRole('link',{name:'원페이지 모션',exact:true})).toHaveAttribute('aria-current','page');
  await page.evaluate(()=>document.fonts.ready);
  for(const width of [320,360,390,400,768,1440]){
    await page.setViewportSize({width,height:900});
    const [nav,h1,button,copy]=await Promise.all([tabs.boundingBox(),title.boundingBox(),reset.boundingBox(),description.boundingBox()]);
    expect(nav).not.toBeNull();expect(h1).not.toBeNull();expect(button).not.toBeNull();expect(copy).not.toBeNull();
    expect(Math.min(h1!.y,button!.y)-(nav!.y+nav!.height)).toBeGreaterThanOrEqual(16);
    expect(button!.x-(h1!.x+h1!.width)).toBeGreaterThanOrEqual(7);
    expect(copy!.y-Math.max(h1!.y+h1!.height,button!.y+button!.height)).toBeGreaterThanOrEqual(8);
    expect(Math.abs(copy!.x-h1!.x)).toBeLessThanOrEqual(1);
    expect(Math.abs(copy!.x+copy!.width-button!.x-button!.width)).toBeLessThanOrEqual(1);
    expect(button!.height).toBeGreaterThanOrEqual(44);
    expect(button!.x+button!.width).toBeLessThanOrEqual(width);
    expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(width+1);
  }
  await page.setViewportSize({width:390,height:844});
  await tabs.getByRole('link',{name:'정지 이미지',exact:true}).click();
  await expect(page.getByRole('heading',{name:'광고 이미지 만들기',exact:true})).toBeVisible();
  await expect(tabs.getByRole('link',{name:'정지 이미지',exact:true})).toHaveAttribute('aria-current','page');
});
