import {test,expect} from '@playwright/test';
import {mockSession,protectedScreen} from './helpers/authenticated-session';

// 상세페이지 만들기: 무료 초안 → 구역 수정·효과 선택 → 이 기기 저장(버전) → 목록에서 다시 열기.
// 서버 AI 기획·크레딧 차감은 연결 전이라 버튼이 꺼져 있어야 한다.
const png=(r:number,g:number,b:number)=>({name:`p${r}.png`,mimeType:'image/png',buffer:Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAEAAAABACAIAAAAlC+aJAAAAZUlEQVR4nO3PQQ3AIADAQEAN/lWgBB0TweOypKegnffs8WdLB7xqQGtAa0BrQGtAa0BrQGtAa0BrQGtAa0BrQGtAa0BrQGtAa0BrQGtAa0BrQGtAa0BrQGtAa0BrQGtAa0BrQPsA2K4CVkrErHkAAAAASUVORK5CYII=','base64')});

test.beforeEach(async({page})=>{await page.addInitScript(()=>localStorage.setItem('aiadcast.ui-language','ko'));await protectedScreen(page,mockSession('detail-page-studio'));});

test('free draft, section edit, mood effect, save with versions and reopen',async({page})=>{
 await page.goto('/#detail-page');
 const studio=page.locator('.dps');
 await studio.getByRole('button',{name:'새 상세페이지'}).click();
 await expect(studio.getByRole('button',{name:/AI 기획 5크레딧/})).toBeDisabled();
 await studio.getByLabel('상품명').fill('탄산 레몬 에이드');
 await studio.getByLabel('업종').selectOption('food');
 await studio.getByLabel('장점·특징 (한 줄에 하나)').fill('상큼한 레몬 과즙\n톡 쏘는 탄산');
 await studio.locator('input[type=file]').setInputFiles([png(1,0,0),png(2,0,0),png(3,0,0)]);
 await expect(studio.locator('.dps-photo')).toHaveCount(3);
 await studio.getByLabel('행사·시즌 (선택)').fill('그랜드 오픈 기념');
 await studio.getByRole('button',{name:'무료 초안 만들기'}).click();

 await expect(studio.getByText('저장 안 됨')).toBeVisible();
 await expect(page.frameLocator('iframe[title="상세페이지 미리보기"]').locator('section[data-stage="hook"]')).toBeVisible();
 await expect(studio.getByLabel('분위기 효과 (무료)')).toHaveValue('bubbles');
 await studio.getByLabel('분위기 효과 (무료)').selectOption('droplets');
 await studio.getByLabel('제목').fill('톡 쏘는\n[[레몬 에이드]]');
 await expect(page.frameLocator('iframe[title="상세페이지 미리보기"]').locator('.fx.droplets')).toHaveCount(1);
 await studio.getByRole('button',{name:'저장',exact:true}).click();
 await expect(studio.getByText(/이 기기에 저장했습니다 · 버전 1개/)).toBeVisible();

 await studio.getByRole('button',{name:/마무리/}).click();
 await expect(studio.getByLabel('시즌·행사 효과 (무료)')).toHaveValue('fireworks');
 await studio.getByLabel('시즌·행사 효과 (무료)').selectOption('none');
 await studio.getByRole('button',{name:'저장',exact:true}).click();
 await expect(studio.getByText(/버전 2개/)).toBeVisible();

 await studio.getByRole('button',{name:'목록'}).click();
 await studio.locator('.dps-saved li').filter({hasText:'탄산 레몬 에이드'}).locator('button').first().click();
 await expect(studio.getByLabel('이전 버전')).toBeVisible();
 await expect(studio.getByRole('button',{name:'점검 ✓'})).toBeVisible();
 await studio.getByRole('button',{name:'점검 ✓'}).click();
 await expect(studio.locator('.dps-issues .error')).toHaveCount(0);
});
