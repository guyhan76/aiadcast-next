export const carouselStyles = ['auto','story','service','expert','editorial','seasonal'] as const;
export type CarouselStyle = typeof carouselStyles[number];
export type ResolvedCarouselStyle = Exclude<CarouselStyle,'auto'>;
export const storyCardPurposes = ['hook','explain','benefit','evidence','scene','cta','closing'] as const;
export type StoryCardPurpose = typeof storyCardPurposes[number];
export type StoryCardLayout = 'immersive'|'editorial';
// Extra fields are optional in the TS shape so saved legacy plans stay editable.
// The v2 validator below requires the complete richer card contract.
export type StoryCard = {scene:string; caption:string; body?:string; purpose?:StoryCardPurpose; layout?:StoryCardLayout; motion?:string};
export type StoryPlan = {continuity:string; cards:StoryCard[]; version?:2; style?:ResolvedCarouselStyle};

export const carouselCounts = [2,4,6,8,10] as const;
export type CarouselCount = typeof carouselCounts[number];
// Keep four cards as the initial choice and the legacy request default.
export const carouselCount = 4;
export const carouselFormat = '4:5';

export function isCarouselCount(value:unknown):value is CarouselCount {
  return typeof value==='number' && carouselCounts.some(count=>count===value);
}

// Mixed-media planning can match an existing odd-sized set. Paid image batches
// continue to use isCarouselCount, not this broader planning-only range.
export function isCarouselPlanCount(value:unknown):value is number {
  return typeof value==='number' && Number.isInteger(value) && value>=2 && value<=10;
}

export function isCarouselStyle(value:unknown):value is CarouselStyle {
  return typeof value==='string' && carouselStyles.some(style=>style===value);
}

function shortText(value:unknown, limit:number, allowEmpty=false):value is string {
  return typeof value==='string' && (allowEmpty||!!value.trim()) && value.length<=limit;
}

function exactKeys(value:object,keys:string[]):boolean {
  const actual=Object.keys(value);
  return actual.length===keys.length && keys.every(key=>Object.hasOwn(value,key));
}

export function validStoryPlan(value:unknown,expectedCount?:number,expectedStyle?:CarouselStyle):value is StoryPlan {
  if(!value || typeof value!=='object' || Array.isArray(value) ||
    (expectedStyle!==undefined&&!isCarouselStyle(expectedStyle))) return false;
  const plan=value as StoryPlan;
  const style=(value as {style?:unknown}).style;
  const richer=plan.version===2,validCount=richer?isCarouselPlanCount:isCarouselCount;
  if((expectedCount!==undefined&&!validCount(expectedCount)) ||
    !exactKeys(plan,richer?['version','style','continuity','cards']:['continuity','cards']) ||
    (expectedStyle!==undefined&&(!richer||(expectedStyle!=='auto'&&plan.style!==expectedStyle))) ||
    (richer&&(!isCarouselStyle(style)||style==='auto')) ||
    !shortText(plan.continuity,320) || !Array.isArray(plan.cards) || !validCount(plan.cards.length) ||
    (expectedCount!==undefined&&plan.cards.length!==expectedCount)) return false;
  return plan.cards.every((card,index)=>{
    if(!card || typeof card!=='object' || Array.isArray(card) ||
      !exactKeys(card,richer?['scene','caption','body','purpose','layout','motion']:['scene','caption']) ||
      !shortText(card.scene,360) || !shortText(card.caption,richer?60:80)) return false;
    if(!richer)return true;
    const purposeAllowed=index===0?card.purpose==='hook':index===plan.cards.length-1
      ?card.purpose==='cta'||card.purpose==='closing'
      :['explain','benefit','evidence','scene'].some(purpose=>purpose===card.purpose);
    return purposeAllowed && ['immersive','editorial'].some(layout=>layout===card.layout) &&
      shortText(card.body,140,true) && shortText(card.motion,120,true);
  }) && new Set(plan.cards.map(card=>card.scene.trim())).size===plan.cards.length;
}
