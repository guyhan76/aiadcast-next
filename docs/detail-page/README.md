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

## 2. 구성 요소

- `src/detail-page/schema.ts` 데이터 계약 (기획 AI가 돌려줄 JSON 형식)
- `src/detail-page/themes.ts` 테마 4종과 업종별 기본 테마
- `src/detail-page/render.ts` 블록 14종 렌더러와 스타일 (860px)
- `src/detail-page/rules.ts` 자동 검수
- `scripts/detail-page-render.mjs` 미리보기·판매용 HTML, 긴 JPG, 구역별 JPG, 모션 MP4·GIF 출력
- `docs/detail-page/examples/*.json` 기준 예시 4종 (보메로 A·B 재현, 49인치 모니터, 스네일 크림)
- `tests-domain/detail-page.test.mjs` 검수 규칙 테스트

## 3. 블록 14종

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

## 4. 흐름 선택 (자동)

- 장면 이미지가 3장 이상이면 시안 A 흐름: hero(scene) → empathy → features → scenes → gallery → spec → reviews → buy → outro
- 상품 사진만 있으면 시안 B 흐름: hero(studio) → glance → feature ×2 → angles → swatches → gallery(duo) → spec → reviews → buy → outro
- 업종별 기본 테마: 스포츠·패션 night-lime, 테크 night-violet, 뷰티 ivory-gold, 생활·식품 paper-mint

## 5. 실행

```bash
node --experimental-strip-types scripts/detail-page-render.mjs docs/detail-page/examples/monitor-49.json \
  --out out/monitor --fonts <Pretendard woff2 폴더> --export --motion
node --experimental-strip-types --test tests-domain/detail-page.test.mjs
```

예시 이미지와 글꼴은 저장소에 넣지 않았습니다 (상표·용량). 프로젝트 파일 `detail-page/standard/` 에 있습니다.

## 6. 아직 연결하지 않은 것

- 기획 AI가 상품 입력에서 이 JSON을 만드는 단계 (Codex 담당)
- 앱 화면 연결, 저장·복구, 구간별 수정, 크레딧 계산
- 장면 이미지 생성 (유료, 대표 승인 후)
