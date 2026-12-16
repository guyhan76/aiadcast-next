import type {ActionFx, HeroMotion} from './effects.ts';
// 상세페이지 데이터 계약.
// 기획(AI)은 이 형태의 JSON만 돌려주고, 화면은 이 데이터를 정해진 블록으로만 그린다.
// 디자인 품질은 블록·테마·규칙이 보장하고, AI는 정해진 칸만 채운다.

/** 문구 표기: [[형광 띠 강조]], **강조색 글자**. 나머지는 그대로 글자로 출력한다. */
export type RichText = string;

export type ImageRole =
  | 'original' // 판매자가 올린 실제 상품 사진. 디테일·각도·콜아웃은 이것만 쓴다.
  | 'scene' // 원본 제품을 합성했거나 판매자가 제공한 연출 장면
  | 'cutout'; // 배경을 지운 원본 제품

export type PageImage = {
  paperFrame?:{width:number;top:number;bottom:number};
  id: string;
  src: string;
  role: ImageRole;
  alt: string;
  /** object-position, 예: "50% 60%" */
  focus?: string;
  /** cover(기본) 또는 contain */
  fit?: 'cover' | 'contain';
  /** 글자가 들어간 참고 이미지(상세페이지 캡처 등). 결과물에 넣지 않고, AI가 글자를 읽어 문구·사양에 반영한다. */
  text?: boolean;
};

export type Fact = {
  key: string;
  label: string;
  /** null 이면 판매자 입력 칸으로 비워 둔다. AI가 지어내지 않는다. */
  value: string | null;
  /** 값의 출처: 판매자 입력, 판매자 제공 이미지 등 */
  source?: string;
  /** 상품 정보 표에 표시할지 */
  showInSpec?: boolean;
};

export type Offer = {
  /** 원 단위 정수. null 이면 가격 입력 칸 */
  price: number | null;
  /** 예: "무료배송 · 내일 도착 보장" */
  delivery: string | null;
  /** 가격 옆 둥근 배지, 예: "당일 로켓배송" */
  badge?: string | null;
  policies: {label: string; value: string | null}[];
  /** 웹 링크용 구매 페이지 주소. 없으면 하단 구매 버튼은 구매 안내 구역으로 이동한다 */
  url?: string | null;
};

/** 실제 주문과 연결된 후기만 받는다. 없으면 후기 구역은 빈 안내로 남는다. */
export type VerifiedReview = {
  orderId: string;
  rating: number;
  body: string;
  author: string;
  date: string;
};

export type Product = {
  id: string;
  name: string;
  /** 영문·브랜드 표기, 마무리 구역 작은 글자 */
  brandLine?: string;
  category: Category;
  facts: Fact[];
  offer: Offer;
  reviews: VerifiedReview[];
};

export type Category = 'sports' | 'tech' | 'beauty' | 'fashion' | 'living' | 'food';

export type ThemeName = 'night-lime' | 'night-violet' | 'ivory-gold' | 'paper-mint';

export type IconName =
  | 'rain' | 'snow' | 'calendar' | 'layers' | 'drop' | 'leaf' | 'stack' | 'mountain' | 'wave'
  | 'monitor' | 'split' | 'speed' | 'palette' | 'eye' | 'plug' | 'arrows' | 'truck' | 'shield'
  | 'sparkle' | 'sun' | 'moon' | 'hand' | 'clock' | 'box' | 'chat';

export type Tone = 'dark' | 'light';

// Local, per occurrence. Edits never replace an uploaded source, a signed
// campaign photograph or another section that references the same photo.
export type PhotoEdit = {image:string;src:string};
export type PhotoLayout = 'auto'|'full'|'left'|'right'|'inset';
type BlockBase = {detailFocus?:{image:string;x:number;y:number};photoEdits?:Record<number,PhotoEdit>; photoLayout?:PhotoLayout; id: string; tone?: Tone; eyebrow?: string; title?: RichText[]};

export type HeroBlock = BlockBase & {
  type: 'hero';
  /** scene: 어두운 장면 사진이 화면을 채움 / studio: 밝은 배경에 원본 제품 */
  variant: 'scene' | 'studio';
  lead?: RichText[];
  badges?: string[];
  /** 빈 문자열이면 사진 없이 글자만 (모든 사진이 글자 있는 상세 이미지일 때) */
  image: string;
  /** 코드로 그리는 무료 효과 (src/detail-page/effects.ts) */
  motion?: HeroMotion;
};

export type EmpathyBlock = BlockBase & {
  type: 'empathy';
  image?: string;
  pains: {icon: IconName; title: string; sub: string}[];
  answer: RichText[];
};

export type GlanceBlock = BlockBase & {
  type: 'glance';
  points: {title: string; sub: RichText[]}[];
};

export type FeaturesBlock = BlockBase & {
  type: 'features';
  items: {image: string; title: string; chip?: string; body: RichText[]; wide?: boolean}[];
  icons?: {icon: IconName; label: RichText[]}[];
};

export type Callout = {
  /** 제품 위 점 위치, 이미지 폭·높이 대비 % */
  x: number;
  y: number;
  /** 라벨 위치, 이미지 대비 % */
  lx: number;
  ly: number;
  title: string;
  sub?: string;
};

export type FeatureBlock = BlockBase & {
  type: 'feature';
  num: number;
  lead?: RichText[];
  image: string;
  callouts?: Callout[];
  tiles?: {icon: IconName; title: string; sub?: string}[];
};

/** 기능 시연(4~6초 무음 모션): 원본 사진을 확대·이동하며 같은 특징을 짚는다. 생성 AI로 제품을 다시 그리지 않는다.
 *  정지 화면에서는 확대 없이 전체 사진과 설명 표시가 함께 보여 같은 내용을 전한다. */
export type DemoBlock = BlockBase & {
  type: 'demo';
  illustration?: 'pbp';
  lead?: RichText[];
  /** 원본 또는 배경 없는 원본 사진만 */
  image: string;
  /** 확대할 곳, 사진 폭·높이 대비 % */
  focus: {x: number; y: number};
  /** 1.2~2.5배 */
  zoom: number;
  /** 4~6초 */
  seconds?: number;
  /** 설명 표시 최대 2개 */
  callouts?: Callout[];
};

export type ScenesBlock = BlockBase & {
  type: 'scenes';
  scenes: {image: string; tag: string; title: string; body: string}[];
};

export type AnglesBlock = BlockBase & {
  type: 'angles';
  shots: {image: string; label: string}[];
};

export type GalleryBlock = BlockBase & {
  type: 'gallery';
  tiles: {image: string; title: string; sub?: string}[];
  /** 2칸 그리드(기본) 또는 세로 4:5 두 장 */
  layout?: 'grid' | 'duo';
};

export type SwatchesBlock = BlockBase & {
  type: 'swatches';
  colors: {hex: string; name: string; sub?: string}[];
};

export type StatsBlock = BlockBase & {
  type: 'stats';
  lead?: RichText[];
  image?: string;
  stats: {value: string; label: string}[];
};

export type SpecBlock = BlockBase & {
  type: 'spec';
  /** Reference product.facts by key so corrections cannot leave a stale chart. */
  presentation?: 'measures' | 'formula' | 'details' | 'notes';
  sizeGuide?: import('./size-guide.ts').SizeGuide;
  keys?: string[];
  image?: string;
};
export type ReviewsBlock = BlockBase & {type: 'reviews'};
/** 구매 유도 구역의 시즌·행사 효과 (src/detail-page/effects.ts). 글자 아래 층에 깔린다. */
export type BuyBlock = BlockBase & {type: 'buy'; image?: string; actionText?: string; fx?: ActionFx | 'none'; lead?: RichText[]; /** 확인된 규격·사양을 구매 안내 안에 함께 보여 준다 */ facts?: boolean};
export type OutroBlock = BlockBase & {type: 'outro'; fx?: ActionFx | 'none'};

export type Block =
  | HeroBlock | EmpathyBlock | GlanceBlock | FeaturesBlock | FeatureBlock | DemoBlock | ScenesBlock
  | AnglesBlock | GalleryBlock | SwatchesBlock | StatsBlock | SpecBlock | ReviewsBlock | BuyBlock | OutroBlock;

export type BlockType = Block['type'];

export type DetailPage = {
  serverPreview?: boolean; // 복구한 축소 사진은 다음에 열 때도 구분한다.
  version: 1;
  projectId: string;
  theme: ThemeName;
  resumeSpecs?:{label:string;value:string}[]; // Verified document values, without permission to re-upload.
  resumeDirection?:import('./campaign.ts').CampaignDirection; // Local draft only.
  resumePositions?:number[]; // Original zero-based positions when a shot was deferred.
  resumeCount?:number; // Requested size of an interrupted draft, never a delivered photo count.
  campaign?: Pick<import('./campaign.ts').CampaignDirection,'look'|'palette'> & {originals?:boolean;publication?:import('./publication.ts').Publication;editorial?:boolean;display?:boolean; frames?:import('./shoot.ts').Frame[];edition?:import('./campaign-layout.ts').Edition; roles:import('./campaign.ts').CampaignDirection['shots'][number]['role'][]};
  productCampaign?: boolean;
  beautyCampaign?: boolean;
  beautyStyle?: import('./beauty-direction.ts').BeautyStyle;
  product: Product;
  images: PageImage[];
  blocks: Block[];
  /** mobile: 360px 휴대폰 폭으로 줄여도 읽히는 큰 글자 기준 (최소 28px, 본문 34px) */
  typeScale?: 'mobile';
  /** 간단 입력 화면의 원문(다시 만들 때 입력칸을 채운다) */
  input?: {
    description: string; request: string; nameRequest?: string;
    /** Source index. Clean photos point to images; reference-only captures are stored locally. */
    photos?: {id: string; imageId?: string; src?: string; capture?: boolean; plain?: boolean; bg?: string}[];
    category?: Category;
  };
  /** Seller-supplied numeric evidence, never model copy. */
  sourceDescription?: string;
};
