import type {VideoShots} from './video-prompt.ts';

// 모션 레시피: 업종·소재별로 검증한 움직임을 고객 대신 고른다.
// 원칙은 하나다. 상품은 그대로 두고 주변(김·물·빛·바람)만 실제처럼 움직인다.
// 원페이지 모션과 상세페이지 섹션 모션이 같은 목록을 쓴다.
export type MotionGroup='food'|'beauty'|'fashion'|'tech'|'home'|'outdoor'|'service'|'basic';
export const motionGroups:readonly (readonly [MotionGroup,string,string])[]=[['food','음식·음료','Food & drink'],['beauty','뷰티','Beauty'],['fashion','패션·잡화','Fashion'],['tech','가전·디지털','Electronics'],['home','생활·주방','Home'],['outdoor','캠핑·여행','Outdoor & travel'],['service','매장·서비스','Places & services'],['basic','기본','Basic']];
export type MotionRecipe={id:string;group:MotionGroup;ko:string;en:string;match:RegExp;shots:VideoShots;avoid?:string;kind?:'service'};

const r=(id:string,group:MotionGroup,ko:string,en:string,match:RegExp,shots:VideoShots,avoid='',kind?:'service'):MotionRecipe=>({id,group,ko,en,match,shots,...(avoid?{avoid}:{}),...(kind?{kind}:{})});

// 위에 있는 항목이 먼저 맞는다. 좁은 소재(치즈, 라떼)를 넓은 업종(음식) 앞에 둔다.
export const motionRecipes:readonly MotionRecipe[]=[
 r('kitchen-heat','home','요리의 열기가 올라와요','Kitchen warmth',/후라이팬|프라이팬|냄비|식칼|도마|주방용품|식기|그릇|에어프라이어|\bpans?\b|\bpots?\b|frying|kitchen|cookware/i,[
  'The first frame shows the cookware in use with warm steam already rising.',
  'Steam curls slowly, warm light moves over the coating and rim.',
  'The steam thins and the cookware holds in the centre.'],'Handle, rim and coating stay identical.'),
 r('cheese-pull','food','치즈가 늘어나요','Cheese pull',/피자|치즈|파니니|라자냐|pizza|cheese/i,[
  'The first frame already shows one piece lifting away from the dish with melted cheese stretching between them, close and appetising.',
  'The cheese strands stretch slowly, thin out and sag naturally while soft steam rises.',
  'The lifted piece settles just above the dish and holds, steam still drifting.'],'Never change the toppings or the number of pieces.'),
 r('latte-swirl','food','우유와 커피가 섞여요','Milk swirl',/라떼|커피|에스프레소|코코아|초콜릿\s*(?:파우더|드링크|우유)|초코우유|밀크티|latte|coffee|cocoa/i,[
  'The first frame already shows milk and coffee (or cocoa) curling together inside the glass or cup.',
  'Soft marbled ribbons spread slowly through the drink, tiny bubbles rise at the rim.',
  'The swirl calms into a finished drink with a gentle glint on the surface.'],'Do not show a hand or an extra jug.'),
 r('ice-splash','food','얼음과 물방울이 튀어요','Ice splash',/음료|주스|에이드|탄산수|맥주|소주|와인|콤부차|생수|스무디|아이스\s*(?:아메리카노|커피|라떼|티)|juice|soda|\bbeer\b|beverage|\bdrinks?\b/i,[
  'The first frame already shows a crisp splash of the drink frozen in the air around the upright container.',
  'In slow motion the droplets arc and fall, cold beads run down the container, ice glints.',
  'The splash settles and the cold, wet container stands clean in the centre.'],'The container never tilts, opens or deforms.'),
 r('grill-sizzle','food','지글지글 익어요','Grill sizzle',/고기|삼겹|갈비(?!탕)|스테이크|구이|치킨|튀김(?!\s*소보로)|돈까스|돈가스|곱창|버거|steak|grill|chicken|burger/i,[
  'The first frame is a close appetising view with juices already glistening and thin smoke rising.',
  'Tiny oil bubbles sizzle at the edges, warm light flickers softly on the surface.',
  'The smoke thins and the finished dish holds in warm light.'],'Do not cut, flip or add pieces.'),
 r('fresh-chill','food','신선한 냉기가 흘러요','Fresh chill',/꽃게|홍게|대게|킹크랩|새우|전복|굴비|생선|모둠회|해산물|수산|연어|오징어|냉동|아이스크림|seafood|salmon|ice cream/i,[
  'The first frame shows the food resting still on ice with cold mist already flowing low around it.',
  'The mist drifts slowly across the ice, small beads of water catch the light.',
  'The mist thins and the food stays perfectly still, fresh and bright.'],'Legs, claws, shells and pieces stay rigid and keep their exact count.'),
 r('fruit-dew','food','과일에 이슬이 맺혀요','Fresh dew',/과일|감귤|귤|사과|딸기|포도|토마토|망고|복숭아|수박|배추|채소|야채|농산물|햅쌀|fruit|berry|tomato|vegetable/i,[
  'The first frame shows the produce in fresh morning light, a few drops of water already falling onto it.',
  'Drops roll slowly over the skin, sunlight moves gently across, one leaf sways.',
  'The light settles and the produce holds still, dewy and bright.'],'Pieces already in the box or on the plate do not move, merge or change count.'),
 r('golden-bake','food','갓 구운 온기가 번져요','Warm bakery light',/빵|베이커리|케이크|쿠키|과자|디저트|도넛|소보로|떡(?!볶)|\bbread|bakery|\bcakes?\b|cookie|dessert/i,[
  'The first frame shows the baked food in warm window light with fine flour or sugar dust already floating down.',
  'Sunlight slides slowly over the crust, faint warmth rises, the dust sparkles.',
  'The dust settles and the food holds still in golden light.']),
 r('steam-rise','food','김이 모락모락 나요','Rising steam',/국밥|국물|곰탕|갈비탕|설렁탕|삼계탕|매운탕|탕수육|찌개|전골|라면|국수|우동|떡볶이|밥|만두|김치|반찬|도시락|밀키트|음식|요리|맛집|식당|soup|noodle|\brice\b|\bmeals?\b|\bfoods?\b|restaurant/i,[
  'The first frame shows the finished dish close up with real steam already rising from its surface.',
  'Thin steam curls slowly upward, the broth or sauce surface trembles very slightly at the edge.',
  'The steam softens and the dish holds still, hot and appetising.'],'Ingredients keep their exact place and count.'),
 r('powder-burst','food','원료가 흩날려요','Ingredient burst',/분말|파우더|단백질|프로틴|유산균|영양제|비타민|홍삼|오메가|건강식품|supplement|protein|vitamin|powder/i,[
  'The first frame shows the upright package with a fine cloud of its natural coloured light and dust already bursting softly behind it.',
  'The fine particles spread in slow motion behind the package and catch the light.',
  'The particles fade and the package stands sharp in clean light.'],'Do not invent ingredients, pills or medical effects. The package stays closed and rigid.'),
 r('beauty-droplet','beauty','투명한 물방울이 맺혀요','Clear droplets',/세럼|앰플|토너|에센스|수분|보습|히알루론|미스트|serum|ampoule|toner|hydrat|moistur/i,[
  'The first frame shows the upright bottle with clear water already rippling around its base and droplets hanging in the air.',
  'In slow motion the droplets fall and rings spread over the water, light caustics move across the bottle.',
  'The water becomes calm and the bottle stands clean with a soft rim light.'],'No faces, skin results or before-and-after.'),
 r('cream-texture','beauty','크림이 부드럽게 흘러요','Cream texture',/크림|로션|마스크팩|클렌징|샴푸|바디워시|화장품|스킨케어|립스틱|립밤|틴트|파운데이션|cream|lotion|sunscreen|shampoo|cosmetic|skincare/i,[
  'The first frame shows the product standing beside a glossy ribbon of its cream already folding onto itself.',
  'The ribbon folds slowly with silky highlights moving over the texture.',
  'The texture rests and the product holds in soft studio light.'],'No faces, skin results or before-and-after.'),
 r('perfume-petal','beauty','꽃잎과 향이 퍼져요','Petals and scent',/향수|디퓨저|캔들|꽃|플라워|향기|perfume|diffuser|candle|flower|fragrance/i,[
  'The first frame shows the product in soft backlight with a few petals already drifting past.',
  'Petals fall slowly at different depths, a very thin mist glows in the light.',
  'The last petal lands and the product holds in a warm glow.']),
 r('shoe-stride','fashion','빛과 먼지가 스쳐요','Light and dust',/운동화|스니커즈|러닝화|구두|부츠|샌들|뮬|신발|슈즈|sneaker|shoe|boot|sandal/i,[
  'The first frame shows the shoe at a low heroic angle with a streak of light already crossing it and fine dust in the air.',
  'The light travels along the upper and reveals the material, dust floats past in slow motion.',
  'The light rests on the silhouette and the shoe holds still.'],'The shoe is not worn, bent or rotated to an unseen side.'),
 r('jewel-glint','fashion','빛이 반짝 지나가요','Glint sweep',/손목시계|시계|주얼리|반지(?!하)|목걸이|귀걸이|선글라스|안경|가방|지갑|핸드백|토트백|백팩|\bwatch|jewel|\brings?\b|necklace|sunglass|\bbags?\b|wallet/i,[
  'The first frame shows the item close up with one bright glint already moving along its edge.',
  'A narrow soft light sweeps slowly over the material and reflections roll naturally.',
  'The sweep ends on the most recognisable detail and holds.'],'Watch hands, logos, stones and stitching never change.'),
 r('fabric-breeze','fashion','옷감이 바람에 살랑여요','Fabric in the breeze',/의류|옷|코트|자켓|재킷|패딩|셔츠|원피스|니트|바지|이불|침구|커튼|타월|apparel|cloth|\bcoat|jacket|shirt|\bdress|bedding|curtain/i,[
  'The first frame shows the fabric with a gentle breeze already moving its loose edge.',
  'The edge ripples softly and light follows the folds, revealing weave and thickness.',
  'The fabric settles into its original shape and holds.'],'Cut, length, buttons, pattern and colour stay identical.'),
 r('air-flow','tech','바람결이 보여요','Visible airflow',/드라이어|드라이기|선풍기|에어컨|공기청정|청소기|dryer|\bfan\b|air condition|purifier|vacuum/i,[
  'The first frame shows the product with soft translucent airflow already streaming from its real outlet.',
  'The airflow bends smoothly and moves light fabric or fine particles nearby.',
  'The flow fades and the product holds with a clean rim light.'],'Air leaves only from the real outlet. The product does not change parts or lights.'),
 r('tech-sweep','tech','빛이 외관을 따라 흘러요','Studio light sweep',/컴퓨터|노트북|모니터|이어폰|헤드폰|스피커|스마트폰|아이폰|갤럭시|태블릿|카메라|충전|전자|가전|기기|computer|laptop|monitor|phone|earbud|headphone|speaker|camera|charger|device/i,[
  'The first frame shows the device on a dark clean set with a line of light already tracing its edge.',
  'The light glides across the surface and shows the real material, reflections move on the table.',
  'The light settles around the full silhouette and holds.'],'Do not invent screen content, ports, buttons or accessories.'),
 r('clean-bubble','home','거품이 가볍게 떠올라요','Floating bubbles',/세제|세탁|비누|주방세제|청소|세차|워시|욕실|detergent|laundry|soap|clean|wash/i,[
  'The first frame shows the subject in bright fresh light with clear bubbles already floating up.',
  'Bubbles rise slowly at different depths and reflect the window, a little clean water glistens.',
  'The bubbles clear away and the subject holds, spotless and bright.'],'Water and foam never pass through or bend the subject.'),
 r('window-light','home','햇살이 천천히 번져요','Morning light',/가구|소파|의자|침대|테이블|조명|인테리어|화분|수납|문구|장난감|유아|유모차|카시트|아기|반려|강아지|고양이|사료|furniture|sofa|chair|bed\b|table|interior|toy|baby|pet\b|dog\b|cat\b/i,[
  'The first frame shows the subject in a lived-in room with window light already moving across it.',
  'Leaf shadows sway slowly on the wall, a sheer curtain breathes, dust glows in the light.',
  'The light rests on the subject and holds.']),
 r('forest-wind','outdoor','숲 바람과 햇살이 스며요','Forest breeze',/텐트|타프|캠핑|등산|낚시|아웃도어|골프|자전거|여행|펜션|호텔|리조트|숙소|tent|camp|hiking|outdoor|golf|travel|hotel|resort/i,[
  'The first frame shows the subject outdoors with sunlight already flickering through moving leaves.',
  'A light breeze moves grass and leaves, sun rays shift slowly, far background drifts.',
  'The breeze calms and the subject holds in warm light.'],'The structure stays standing in its exact shape. Do not show it being set up or folded.'),
 r('service-space','service','공간에 생기가 돌아요','Living space',/병원|의원|치과|피부과|필라테스|요가|헬스|미용실|헤어|네일|학원|교육|상담|컨설팅|부동산|카페|매장|오픈|예약|서비스|시술|clinic|pilates|yoga|gym|salon|academy|consult|cafe|service/i,[
  'The first frame shows the real place from the reference with daylight already moving through it.',
  'The camera drifts forward very slowly, plants, curtains and light move naturally.',
  'The view settles on the most recognisable part of the place and holds.'],'No invented customers, staff faces, certificates or results.','service'),
 r('hero-light','basic','상품을 돋보이게 비춰요','Hero light',/$^/,[
  'The first frame shows the subject sharp in the centre with a soft light already moving across it.',
  'The light glides slowly, the shadow shifts and a few fine particles float in the background.',
  'The light rests on the full subject and holds.']),
];
export const motionRecipe=(id:unknown)=>motionRecipes.find(m=>m.id===id);
/** 맞는 소재가 없으면 undefined. 부르는 쪽에서 AI 분석이나 기본 연출로 넘긴다. 제목이 설명보다 먼저다. */
export function matchMotionRecipe(...texts:string[]):MotionRecipe|undefined{
 for(const text of texts){const found=motionRecipes.find(m=>m.match.test(text));if(found)return found;}
 return undefined;
}

/** 상품 변형을 막는 공통 지시. AI가 장면을 짤 때도 함께 보낸다(강조 칸 600자 제한 안). */
export const motionSteady='One continuous take, no cuts. Camera nearly locked with a very slow push-in. The advertised subject is rigid: same shape, proportions, colour, printed label and count as the references in every frame. Only the surroundings move.';
const clear='Remove any advertising lettering, prices, badges, icons, borders, buttons or phone interface seen in the references; keep only marks physically printed on the real product. Add no text.';
const room='One tall 9:16 photograph of a real set: the same wall, table, floor or scenery continues in sharp, natural detail to all four edges of the frame. Film from slightly further back so the subject sits in the middle of the frame with real, uncluttered background above and below it.';
const loop='The last frame closely matches the first so the clip can repeat.';
/** 레시피를 영상 주문의 3개 장면(각 900자 이내)으로 바꾼다. */
export function recipeShots(recipe:MotionRecipe,extra=''):VideoShots{
 return [
  [recipe.shots[0],room,motionSteady].join(' '),
  [recipe.shots[1],recipe.avoid,clear].filter(Boolean).join(' '),
  [recipe.shots[2],loop,extra].filter(Boolean).join(' '),
 ].map(s=>s.slice(0,900)) as VideoShots;
}
export type SectionFilm={film:string;still:string;end:string;summary:string;suitable:boolean};
/** AI가 이 섹션을 보고 정한 장면(server/section-film.mjs)을 같은 3개 장면 형식으로 바꾼다. 변형 방지 지시는 레시피와 같다. */
export function filmShots(f:SectionFilm,extra=''):VideoShots{
 return [
  [f.film,room].join(' '),
  [motionSteady,f.still&&'Never moves or changes: '+f.still,clear].filter(Boolean).join(' '),
  [f.end,loop,extra].filter(Boolean).join(' '),
 ].map(s=>s.slice(0,900)) as VideoShots;
}
