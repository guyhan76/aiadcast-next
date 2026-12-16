import type {CampaignDirection} from './campaign.ts';
import type {DetailPage,Fact} from './schema.ts';
import {beautyGroup,condition} from './beauty-direction.ts';
import {isDisplay} from './display-editorial.ts';
import {isDetailCommand} from './intent.ts';

// The model proposes a visual purpose. No model HTML, coordinates, statistics,
// effect commands or free-form CSS ever enter the drawing layer.
export const subjects=['promise','width','curve','refresh','split','colour','ports','texture','formula','results',
  'shade','construction','stride','fit','scene','usage','finish'] as const;
export type Subject=typeof subjects[number];
export const finishes=['carbon','ice','navy','champagne','shell','orchid','track','forest','stone'] as const;
export type Finish=typeof finishes[number];
export type Publication={version:1;finish:Finish;family:'display'|'beauty'|'running'|'general';topics:Subject[]};
type Row={label:string;value:string|null};

// Narrow literal transcription. Never derive response time from fps, actual
// dimensions from a diagonal, missing layers from a model name, or a result
// from a beauty campaign. Retain qualifiers. No figures from styling requests.
const units:[string,RegExp][]=[
  ['화면 비율',/^(?:화면\s*비(?:율)?\s*)?((?:32|21|16)\s*[:：]\s*(?:9|10))\s*(?:와이드|비율|화면비)?$/i],
  ['화면 크기',/^(?:화면\s*크기\s*)?(\d{1,3}(?:\.\d+)?\s*(?:인치|형|″|"))$/],
  ['주사율',/^(?:주사율\s*)?((?:최대\s*)?\d{2,3}\s*hz)\s*(?:주사율)?$/i],
  ['응답속도',/^(?:응답\s*속도\s*)?((?:OD\s*)?\d+(?:\.\d+)?\s*ms(?:\s*\(?OD\)?)?)\s*(?:응답속도)?$/i],
  ['곡률',/^(?:곡률\s*)?(\d{3,4}R)\s*(?:커브드|곡률)?$/i],
  ['해상도',/^((?:D?U?FHD|D?QHD|UHD|\d{3,4}\s*[x×]\s*\d{3,4}))$/i],
  ['시야각',/^(?:광?시야각\s*)?(\d{2,3}°)\s*(?:광?시야각)?$/],
  ['명암비',/^(?:명암비\s*)?(\d{1,3},?\d{3}:1)\s*(?:명암비)?$/],
  ['패널',/^((?:광시야각\s*)?(?:VA|IPS|OLED|TN))\s*(?:패널)?$/i],
  ['색역',/^((?:DCI-P3|sRGB)\s*\d{1,3}(?:\.\d+)?\s*%)$/i],
  ['화면 분할',/^((?:PBP|Picture by Picture)(?:\s*지원)?)$/i],
  ['색 표현',/^((?:퀀텀\s*닷|Quantum Dot)(?:\s*디스플레이)?)$/i],
  ['다이내믹 레인지',/^(HDR(?:10)?(?:\s*지원)?)$/i],
  ['베젤',/^(베젤리스|bezelless)$/i],
  ['동기화',/^((?:AMD\s*)?FreeSync|G-SYNC compatible)$/i],
  ['무게',/^(?:한 짝\s*)?(?:무게|중량)\s*((?:약\s*)?\d+(?:\.\d+)?\s*g(?:\s*\([^()]{1,16}\))?)$/i],
  ['드롭',/^(?:힐\s*)?드[롭랍]\s*(\d+(?:\.\d+)?\s*mm)$/i],
  ['용량',/^(?:용량\s*)?(\d+(?:\.\d+)?\s*ml)$/i],
];
const key=(s:string)=>s.toLowerCase().replace(/[\s：:]/g,'');
export function literalSpecs(description:string,existing:Row[]=[]) {
  const candidates:Row[]=[];
  for(const raw of description.split(/\r?\n/)){
    const line=raw.trim().replace(/^\s*(?:[-•]|\d{1,2}[.)]\s+)\s*/,'');
    if(!line || isDetailCommand(line) || /(?:[~=～]|미지원|제외|금지|불가|아님|없음|미정|추정|예시|참고|비교|조건|이하|이상|[?？])/.test(line))continue;
    for(const single of line.split(/\s*[·|]\s*|,\s+/)){
      for(const [label,pattern] of units){
        const m=pattern.exec(single.trim());
        if(m){candidates.push({label,value:m[1]});break;}
      }
    }
  }
  return candidates.filter((p,i)=>!existing.some(f=>key(f.label)===key(p.label)||key(f.value??'')===key(p.value!)) &&
    candidates.findIndex(v=>v.label===p.label)===i && !candidates.some(v=>v.label===p.label&&key(v.value!)!==key(p.value!)));
}

export function salesFacts(existing:Row[],description:string){
  const facts=existing.map(f=>({...f,label:f.label.replace(/^(?:[-•]|\d{1,2}[.)]\s+)\s*/,'')}))
    .filter(f=>f.label && !/^(?:(?:화면\s*비(?:율)?|명암비)\s*)?[\d, ]+$/.test(f.label));
  return [...facts,...literalSpecs(description,facts)];
}

export function publication(d:CampaignDirection):Publication|undefined {
  if(!d.publication || !d.concept || !d.shots.every(s=>s.art))return;
  const family=isDisplay(d)?'display':d.category==='beauty'?'beauty':
    /러닝화|런닝화|운동화|마라톤화|조깅화|러닝슈즈|running shoe|sneaker/i.test(d.subject+' '+d.item)?'running':'general';
  const preferred=d.publication.finish;
  const finish:Finish=family==='beauty'?
    (['navy','champagne','shell','orchid','ice'].includes(preferred)?preferred:
      /파운데이션|립스틱|쿠션/.test(d.subject)?'shell':d.palette==='gold'?'champagne':d.palette==='lilac'?'orchid':'navy'):
    family==='running'?'track':family==='display'?(preferred==='ice'?'ice':'carbon'):finishes.includes(preferred)?preferred:'stone';
  const topics:Subject[]=d.shots.map((s,i)=>{
    if(!i)return 'promise';
    if(s.role==='finish')return 'finish';
    const t=s.topic;
    if(t && subjects.includes(t) && t!=='promise' && t!=='finish')return t;
    if(s.art?.purpose==='ingredients')return 'formula';
    if(s.art?.purpose==='evidence')return 'results';
    if(s.art?.purpose==='material')return 'texture';
    return s.role==='use'?'usage':'scene';
  });
  return {version:1,family,finish,topics};
}
export type Layout='lead'|'field'|'spread'|'rail'|'reverse'|'orbit'|'numeral'|'pair'|'index'|'close';
export type Panel={topic:Subject;layout:Layout;rows:Fact[];notes:Fact[]};
const groups:Partial<Record<Subject,RegExp>>={
  width:/화면\s*비|가로세로비|종횡비|화면비|비율/,curve:/곡률|시야각/,refresh:/주사율|응답\s*속도|리프레시|동기화/,
  split:/화면\s*분할|동시\s*입력|PBP/i,colour:/색역|명암비|패널|색재현|색상수|색공간|색 표현|다이내믹 레인지|HDR|DCI-P3/i,
  ports:/단자|연결|입력|출력|HDMI|포트|DisplayPort|오디오|DP\b/i,construction:/갑피|플레이트|밑창|아웃솔|중창|안감|미드솔|겉감|고무|폼|소재|구조/,
  stride:/드롭|드랍|앞꿈치|뒤꿈치|앞굽|뒷굽|무게|중량|레이어/,fit:/사이즈|발볼|착화|권장/,shade:/호수|색상|컬러|피니시|색조/,usage:/사용법|사용량|사용\s*순서/,
};
export function panelsFor(page:DetailPage,pub:Publication) {
  const spec=page.blocks.find(b=>b.type==='spec' && !b.sizeGuide);
  const rows=page.product.facts.filter(f=>spec?.type==='spec' && (!spec.keys||spec.keys.includes(f.key)) && f.value && f.showInSpec!==false);
  const used=new Set<string>();
  const panels:Panel[]=pub.topics.map(topic=>({topic,layout:'field',rows:[],notes:[]}));
  const visible=new Set(page.blocks.flatMap(b=>b.detailFocus?[]:b.type==='features'?b.items.map(v=>v.image):
    b.type==='empathy'||b.type==='hero'?[b.image]:[]));
  const notes=rows.filter(f=>condition.test(f.label));
  const take=(panel:Panel,which:(f:Fact)=>boolean,limit=4)=>{
    for(const f of rows)if(panel.rows.length<limit && !used.has(f.key) && !condition.test(f.label) &&
      f.value!.length<=66 && f.label.length<=24 && which(f)){
      panel.rows.push(f);used.add(f.key);
    }
  };
  // Allocate facts exactly once by key. On every edit re-resolve the live
  // values, so a deleted size or test result cannot survive in a callout.
  for(const [i,panel] of panels.entries()){
    if(!i || !visible.has(page.images[i]?.id))continue;
    const {topic}=panel;
    if(topic==='formula' && pub.family==='beauty')take(panel,f=>beautyGroup(f)==='formula');
    else if(topic==='results' && pub.family==='beauty'){
      if(notes.length && !notes.some(f=>/가상|예시|미확인|시안/.test(f.value!))){
        take(panel,f=>beautyGroup(f)==='measures' && f.value!.length<=10,6);
        if(panel.rows.length){panel.notes=notes;for(const f of notes)used.add(f.key);}
      }
    }else if(groups[topic])take(panel,f=>groups[topic]!.test(f.label) && (pub.family!=='beauty'||beautyGroup(f)==='details'));
  }
  const first=panels[0];
  if(first && visible.has(page.images[0]?.id))take(first,f=>f.value!.length<=11 && f.label.length<=12 &&
    /화면 크기|해상도|곡률|주사율|응답속도|패널|화면 비율|용량|무게|드롭|사이즈|두께|중량|색상 수/.test(f.label) && !/%|위$|배$/.test(f.value!),3);
  const seen=new Set<Layout>();
  panels.forEach((p,i)=>{
    const priority=p.topic==='refresh'?/주사율|리프레시/:p.topic==='curve'?/곡률/:undefined;
    if(priority)p.rows.sort((a,b)=>Number(priority.test(b.label))-Number(priority.test(a.label)));
    const metric=p.rows[0]?.value??'';
    const side:Layout=i%2?'rail':'reverse';
    let layout:Layout=i===0?'lead':p.topic==='finish'?'close':
      p.topic==='width'&&/^32\s*[:：]\s*9$/.test(metric)?'spread':
      p.topic==='split'&&p.rows.some(r=>/^(?:PBP|Picture by Picture)(?:\s*지원)?$/i.test(r.value!))?'pair':
      p.topic==='results' && p.notes.length && p.rows.length>=2?'orbit':
      (p.topic==='construction'||p.topic==='formula'||p.topic==='ports')&&p.rows.length?'index':
      p.topic!=='curve' && metric.length>0 && metric.length<=10 && /\d/.test(metric) && !/%|배$|위$/.test(metric) && pub.family!=='beauty'?'numeral':
      ['texture','usage','fit','shade'].includes(p.topic)&&pub.family!=='display'?side:'field';
    if(i>0&&layout===panels[i-1].layout && p.topic!=='refresh')layout=layout==='field'?(pub.family==='display'?'reverse':side):'field';
    if(layout==='spread' && p.topic!=='width')layout='reverse';
    if(i>2 && seen.size<3 && !p.rows.length && layout==='field')layout=side;
    p.layout=layout;seen.add(layout);
  });
  return {panels,remaining:rows.filter(f=>!used.has(f.key))};
}
