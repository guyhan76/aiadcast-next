# 상세페이지 만들기: 기준 품질과 자동 생성 구조

기준 결과물은 대표가 2026-12-10에 전달한 **나이키 보메로 18 GORE-TEX 시안 2종**입니다. 시안 A는 장면 이미지를 쓰고, 시안 B는 상품 사진만 씁니다. 목표는 어떤 상품을 넣어도 같은 수준의 상세페이지가 자동으로 나오게 하는 것입니다.

품질은 AI가 아니라 **블록, 테마, 검수 규칙**이 만듭니다. AI(기획 단계)는 아래 데이터 형식의 빈칸만 채웁니다.

## 1. 기준 시안이 좋은 이유

| 요소 | 기준 시안에서 한 것 | 이 구조에서 고정한 규칙 |
|---|---|---|
| 흐름 | 후킹 → 공감 → 선택 이유 3개 → 사용 장면 → 디테일 → 정보 → 후기 → 구매 → 마무리 | 첫 구역은 hero, 구매(buy) 필수, 마지막은 buy 또는 outro |
| 제목 | Pretendard Black 52~76px, 한 줄 10~14자, 핵심 구절에 형광 띠 | 줄 길이를 글자 폭으로 계산해 넘으면 오류. 강조는 `[[ ]]`(띠)와 `** **`(강조색) 두 가지만 |
| 본문 | 21~23px, 두 줄, 왼쪽 강조선 | 본문 2줄 제한 |
| 여백 | 좌우 64px, 구역 위아래 96px | 블록 CSS에 고정 |
| 사진 | 장면 사진은 위아래를 투명하게 녹이고, 원본 사진은 스튜디오 배경을 가장자리에서 흐리게 | 블록마다 마스크 방식 고정 |
| 사실 | 입력되지 않은 색상·사이즈·소재는 빈칸, 후기는 빈 안내 | 사양에 없는 숫자를 쓰면 오류, 빈 사실은 판매자 입력 칸, 후기는 주문 번호가 있는 것만 |
| 모션 | 후킹(빗줄기+줌), 장면 전환, 각도 전환, 콜아웃 선 그리기 | 모션은 한 구역에 하나, 화면 밖에서는 멈춤, 정지 화면 대체와 MP4·GIF 자동 저장 |
| 색 | 어두운 남색 + 라임 강조, 밝은 구역은 종이색 | 테마 4종, 강조색은 띠·번호·버튼에만 |

## 2. 설득 흐름: 후킹 → 장점 소개 → 문제 해결 → 구매 행동

대표 지시(2026-12-11)에 따라 모든 페이지는 네 단계로 짭니다. 블록마다 단계가 정해져 있고(`src/detail-page/flow.ts`), 단계마다 스킬 규칙과 모션이 붙습니다. 검수는 후킹·구매 단계가 없으면 오류, 순서가 뒤바뀌면 경고를 냅니다.

| 단계 | 구매자의 질문 | 블록 | 스킬 규칙 | 모션 (정지 화면으로도 뜻이 통함) |
|---|---|---|---|---|
| 후킹 | 이게 뭐고, 왜 지금 봐야 하지? | hero | 3초 안에 상품과 구매 이유 1개, 업종별 후킹 공식, 제목 3줄·한 줄 10자 안팎, 강조 띠 1곳 | 장면 줌, 빗줄기 같은 분위기 효과, 스튜디오 빛 반사 |
| 장점 소개 | 뭐가 좋지? | glance, features, stats | 장점 3개, 숫자는 확인된 사양만, 한 화면 정보 3개 이하 | 숫자·장점이 0.5초 간격으로 떠오름 |
| 문제 해결 | 내 불편이 해결되나? 믿어도 되나? | empathy, feature, scenes, angles, gallery, swatches, spec, reviews | 불편 3개 → 해결 문장, 원본 사진 콜아웃, 사용 장면, 디테일, 정보 표, 실제 후기만 | 불편이 차례로 나타나고 해결 문장 강조, 콜아웃 선 그리기, 장면 전환, 각도 전환 |
| 구매 행동 | 얼마고 언제 오지? | buy, outro | 가격·배송·혜택 한 화면, 강조색은 배지·버튼에만, 마무리는 후킹과 호응 | 가격이 떠오르고 배송 배지 강조, 웹 링크에서는 하단 구매 버튼이 따라옴 |

모션은 화면에 들어올 때 한 번 재생되고 화면 밖에서는 멈춥니다. 움직임 줄이기 설정과 쇼핑몰용 JPG에서는 최종 화면으로 고정됩니다. 모션 구역마다 MP4·GIF가 따로 저장됩니다.

## 3. 자동 생성 파이프라인

1. 판매자 입력: 상품명, 특징 2~3줄, 사진(역할: 원본·연출 장면·누끼), 가격·배송, 확인된 사양
2. 기획 AI (`server/detail-page-planner.mjs`, ChatGPT 작성 → Claude 검토): 흐름과 구역은 코드가 정하고, 모델은 문구·아이콘·콜아웃만 채움 (gpt-5.5, JSON 스키마 고정)
3. 자동 검수 (`rules.ts`): 금지 표현, 사양에 없는 숫자, 화장품 기능성 표현, 줄 길이, 정보 밀도, 사진 역할, 후기, 설득 흐름. 오류면 오류 목록을 넣어 최대 2회 자동 수정, 그래도 실패하면 고객에게 보이지 않음
4. 렌더링 (`render.ts`): 860px 페이지, 테마 자동 선택
5. 내보내기 (`scripts/detail-page-render.mjs`): 웹 링크 HTML, 긴 JPG, 구역별 JPG, 쿠팡 780px·스마트스토어 860px 분할본, 모션 MP4·GIF
6. 판매자 확인: 빈 사실(판매자 입력 칸), 상품정보제공고시 항목(`notice.ts`)

`scripts/detail-page-plan.mjs` 로 2~3단계를 실제로 돌려 볼 수 있습니다 (`docs/detail-page/examples/*.input.json` → `*.auto.json`).

## 4. 구성 요소

- `src/detail-page/schema.ts` 데이터 계약 (기획 AI가 돌려줄 JSON 형식)
- `src/detail-page/themes.ts` 테마 4종과 업종별 기본 테마
- `src/detail-page/render.ts` 블록 14종 렌더러와 스타일 (860px)
- `src/detail-page/rules.ts` 자동 검수
- `scripts/detail-page-render.mjs` 미리보기·판매용 HTML, 긴 JPG, 구역별 JPG, 모션 MP4·GIF 출력
- `docs/detail-page/examples/*.json` 기준 예시 4종 (보메로 A·B 재현, 49인치 모니터, 스네일 크림)
- `tests-domain/detail-page.test.mjs` 검수 규칙 테스트

## 5. 블록 14종

| 블록 | 쓰임 | 모션 |
|---|---|---|
| hero (scene / studio) | 첫 화면. 장면형은 어두운 배경 + 장면 사진, 스튜디오형은 밝은 배경 + 원본 제품 | 빗줄기·줌 / 빛 반사 |
| empathy | 불편 3개 + 답 | |
| glance | 한눈에 보는 특징 3개 | |
| features | 선택 이유 3개 (사진 + 번호) + 아이콘 줄 | |
| feature | 기능 하나를 원본 사진 위 콜아웃으로 설명 | 선 그리기 |
| scenes | 사용 장면 2~4개 | 장면 전환 |
| angles | 원본 사진 3~6장 각도 전환 | 각도 전환 |
| gallery (grid / duo) | 디테일 컷 (원본만) | |
| swatches | 색상 | |
| stats | 큰 숫자 2~4개 (+ 제품 사진) | |
| spec / reviews / buy / outro | 상품 정보 표, 후기, 가격·배송, 마무리 | |

## 6. 흐름 선택 (자동)

- 장면 이미지가 3장 이상이면 장면형: hero(scene) → features → stats → empathy → scenes → gallery → spec → reviews → buy → outro
- 상품 사진만 있으면 사진형: hero(studio) → glance → stats → empathy → feature ×2 → angles → swatches → gallery(duo) → spec → reviews → buy → outro
- 업종별 기본 테마: 스포츠·패션 night-lime, 테크 night-violet, 뷰티 ivory-gold, 생활·식품 paper-mint

## 7. 실행

```bash
node --experimental-strip-types scripts/detail-page-render.mjs docs/detail-page/examples/monitor-49.json \
  --out out/monitor --fonts <Pretendard woff2 폴더> --export --motion
node --experimental-strip-types --test tests-domain/detail-page.test.mjs
```

예시 이미지와 글꼴은 저장소에 넣지 않았습니다 (상표·용량). 프로젝트 파일 `detail-page/standard/` 에 있습니다.

## 8. 아직 연결하지 않은 것

- 앱 화면 연결, 저장·복구, 구간별 수정, 크레딧 차감 (ChatGPT 제안: 검수 통과한 기획 1크레딧, HTML·JPG·자체 모션 0크레딧. 대표 결정 필요)
- 사진 역할 자동 분류 (지금은 판매자가 지정)
- 쇼핑몰 규격 공식 확인 (쿠팡 780px·3000px, 스마트스토어 860px는 조사값)
- 장면 이미지 생성 (유료, 대표 승인 후)
