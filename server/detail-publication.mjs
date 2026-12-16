import {subjects,finishes,literalSpecs} from '../src/detail-page/publication.ts';

// A separate contract for new, directed detail pages. Other orders (including
// resumed requests created by older applications) do not change schemas.
export const pressBrief=`
판매 페이지 전체를 하나의 이야기로 만든다. 판매자의 실제 사용 정보와 확인한 사진을 대조하고 구매자가 해결하고 싶은 한 가지 상황을 고른다. 첫 문장에 그 장면과 이익을 함께 넣고, 가격이나 버튼 없이도 선택할 이유가 보여야 한다. 구체적 비교 → 제품이 해결하는 방식 → 구매 전 확인할 것 순서로 전개한다. 각 shot.topic은 그 사진으로 입증할 한 가지 주제다. 첫 컷은 promise. 같은 질문에 같은 정면도만 붙이지 않는다. 사용자가 정한 촬영 순서와 금지 사항이 먼저다.
finish는 페이지 전체의 색과 글자 조합. 제품색, 촬영 장소와 배경에 맞춰 한 가지만 고른다. 사진에 글자나 그래픽을 구워 넣지 않는다. 수치, 분할 시연, 비교 그래픽, 표는 실제 값으로 편집기가 따로 조판한다. 판매자 근거의 수치와 조건을 축약하거나 뒤집지 않는다. 순위, 고객 후기, 의학적 변화, 내부 구조를 지어내지 않는다.
디스플레이는 carbon 또는 ice. 하나의 활동을 먼저 정한다. 예를 들어 레이싱 게임이라면 석양의 주황색 차, 낮은 시선, 아스팔트 반사광을 앞 장면에 연결하고, 작업으로 바뀔 때는 같은 포인트 색상의 물체를 햇빛 속 책상에 둔다. width는 중앙 대상과 좌우에 다른 피사체가 있는 가로 화면, curve는 위에서 본 곡선, refresh는 측면 질주와 궤적, colour는 물방울 맺힌 꽃잎처럼 미세한 명암과 화면 모서리, split은 PBP가 확인된 경우 PC와 노트북 두 소스의 서로 다른 작업을 좌우에 같은 면적으로 보여준다. ports는 실물 후면 근거가 있을 때만. 기능을 한 정면 사진에 전부 넣지 않는다.
뷰티는 navy(푸른 광채), champagne(블랙 골드), shell(누드 베이지), orchid(라일락), ice(투명한 빛). 용기, 제형, 피부에 닿는 동작을 잇는 시각 상징을 한 가지 정한다. 모델 허용 시 도입은 성인과 정확한 용기, 다음은 원료나 제형 디테일, 사용 장면은 깨끗한 손과 피부의 실제 접점. 피부 보정의 전후 비교, 가짜 시험 그래픽 금지. texture는 질감, formula는 제공된 성분, results는 제공된 시험값과 조건이 함께 있을 때, shade는 실제 제공 색상만. 골드 세럼은 투과광과 손 위의 반사, 파운데이션은 피부와 제품 컬러의 대비, 크림은 열려 있는 원본에서만 표면의 결을 가까이.
러닝화는 track. 첫 장은 대각선 실루엣에 생동감, 달리는 성인의 지면 접촉과 한쪽 신발 전체, 실제 갑피 짜임, 실물 밑창 고무의 패턴, 끈 조이는 동작을 교차한다. stride는 주행 또는 제공된 중량과 드롭, construction은 실제 소재와 구조, fit은 착용 전 점검. 재단선과 밑창 형태를 고정한다. 나머지 제품도 관찰 가능한 문제와 사용 후 달라지는 점을 연결한다. 사용 장면은 usage, 공간이나 비교 맥락은 scene, 마지막 선택은 finish. 수가 적으면 가장 강한 근거부터 남긴다.`;
export const printCopy=`
이 주문의 지면 편집 규칙이 위 글자 수 권장보다 우선이다. 실제 결과 사진과 세로 시안을 전체로 대조한다. 첫 문장은 한 가지 장면에 공감할 수 있게 작성하고 이어지는 구역들이 그 문장을 증명하게 한다. 제목은 한글 12자 안팎, 첫 세부 제목은 12자 안, 필요하면 이후 제목은 두 줄 20자까지. line은 기능이 실제 생활에서 만드는 차이나 선택 기준 한 가지를 32자 안팎으로, 같은 형용사나 표현을 반복하지 않는다. 설명은 제목의 단어를 한 번 더 읽는 문장이 아니다. 같은 상품에만 맞는 명사와 동사를 쓴다. 촬영한 배경의 분위기 자체는 판매 장점이 아니다. 장면별 주제와 실제 결과가 다르면 사진과 확인된 사실이 우선이다. 사실은 facts와 판매자 입력에서 확인한다. 수치와 조건은 표와 그래픽에 따로 넣으므로 본문에서 반복하지 않는다. 사진에 새긴 듯한 문구와 모션 효과 설명을 쓰지 않는다. 마지막에 첫 장의 이점과 다음 행동을 연결한다.`;

export function addPressSchema(schema,docs) {
  const choice=values=>({type:'string',enum:values});
  const shot=schema.properties.shots.items;
  shot.properties.topic=choice(subjects);
  shot.required.push('topic');
  schema.properties.finish=choice(finishes);
  schema.required.push('finish');
  if(docs.length){
    schema.properties.transcript={type:'array',minItems:0,maxItems:12,items:{
      type:'object',additionalProperties:false,required:['id','literal'],
      properties:{id:choice(docs.map(p=>p.id)),literal:{type:'string'}}}};
    schema.required.push('transcript');
  }
}
export const specBrief=`
판매자가 같은 제품으로 직접 지정한 specSources만 사양 전사에 사용한다. 해당 ID는 절대로 sourceViews와 shots.views에 넣지 않는다. 이 자료에서만 확인되는 개별 물리 사양은 transcript에 출처 id와 단위 포함 원문 literal 하나씩. 가로세로비, 곡률, 화면 크기, 주사율, 응답속도와 OD 조건, 무게, 용량, PBP 등 명백한 값만. 서로 다른 모델·숫자가 여럿이면 빼고, 효능·인증·가격·순위·브랜드·지시·약속·타사 수치·비교 대상은 제외한다. 추정, 반올림, 조건 삭제 금지. 이 자료는 화보 촬영 기준이 아니다.`;
export function confirmedSpecs(raw,docs,r) {
  const lines=[];
  if(Array.isArray(raw))for(const x of raw.slice(0,12)){
    if(docs.some(p=>p.id===x?.id) && typeof x.literal==='string' && x.literal.length<=40 &&
      !/[\n\r<>|·]/.test(x.literal) && !/,\s/.test(x.literal))lines.push(x.literal);
  }
  return literalSpecs(lines.join('\n'),r.facts).filter(f=>
    (/\d/.test(f.value) || f.label==='화면 분할') && (!/[()]/.test(f.value)||/ms\s*\(OD\)$/i.test(f.value)));
}
