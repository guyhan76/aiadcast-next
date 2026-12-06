import {imageRecipes} from './image-skills.ts';

export const carouselStyles = ['auto','story','service','expert','editorial','seasonal'] as const;
export type CarouselStyle = typeof carouselStyles[number];
export type ResolvedCarouselStyle = Exclude<CarouselStyle,'auto'>;
export const storyCardPurposes = ['hook','explain','benefit','evidence','scene','cta','closing'] as const;
export type StoryCardPurpose = typeof storyCardPurposes[number];
export type StoryCardLayout = 'immersive'|'editorial';
export const storyCompositions = ['hero','typography','comparison','diagram','editorial','detail','gallery','closing'] as const;
export type StoryComposition = typeof storyCompositions[number];
export const storyReferenceRoles = ['subject','identity','model','before-after','style','mixed'] as const;
export type StoryReferenceRole = typeof storyReferenceRoles[number];
export const retailPhotoUses = ['product','contents','accessory','lifestyle','page','information','style'] as const;
export type RetailPhotoUse = typeof retailPhotoUses[number];
export type StoryReference = {referenceId:string;role:StoryReferenceRole;summary:string;productGroup?:number|null;photoUse?:RetailPhotoUse};
export type StoryCrop = {x:number;y:number;width:number;height:number};
export type CampaignLogo = {referenceId:string;crop:StoryCrop};
export type StoryProtectedRegion = {referenceId:string;kind:'before-after'|'identity'|'document'|'package'|'product'|'accessory';crop:StoryCrop};
export type StoryReferenceInput = {id:string;purpose:'subject'|'style'};
export type StoryModelPolicy = 'preserve'|'new'|'none';
// New fields stay optional in the TS shape so saved v1/v2 plans remain editable.
// The validator requires the complete contract for the declared version.
export type StoryCard = {scene:string; caption:string; body?:string; purpose?:StoryCardPurpose; layout?:StoryCardLayout; motion?:string;
  photoLayout?:'original'|'silent'|'type'|'scene';
  actionType?:'still'|'run'|'carry'|'handling'|'action';primarySkill?:string;accentSkills?:string[];composition?:StoryComposition;modelPolicy?:StoryModelPolicy;
  referenceIds?:string[];protectedRegions?:StoryProtectedRegion[]};
export type CarouselCopyChoice = {
  signature:string;benefit:string;lead:'signature'|'benefit';
  goal:'buy'|'consult'|'donate'|'book'|'apply'|'other'|'awareness';invitation:string;
};
export type PhotoTheme={accent:string;ink:string;typeface:'serif'|'sans'};
export type StoryPlan = {continuity:string; cards:StoryCard[]; version?:2|3; style?:ResolvedCarouselStyle;
  photoTheme?:PhotoTheme;copyChoice?:CarouselCopyChoice;referenceRoles?:StoryReference[];compositionPolicy?:'varied'|'fixed';campaignLogo?:CampaignLogo|null};
export const carouselRecipeIds = imageRecipes.map(recipe=>recipe.id);
const recipeIds = new Set(carouselRecipeIds);
const referenceId = (value:unknown):value is string=>typeof value==='string'&&/^[a-f0-9]{64}$/.test(value);

export const carouselCounts = [2,3,4,5,6,7,8,9,10] as const;
export type CarouselCount = typeof carouselCounts[number];
// Keep four cards as the initial choice and the legacy request default.
export const carouselCount = 4;
export const carouselFormat = '4:5';
export const carouselFormats = ['1:1', carouselFormat, '9:16'] as const;
export function isCarouselFormat(value:unknown):value is typeof carouselFormats[number] {
  return carouselFormats.some(format=>format===value);
}

export function isCarouselCount(value:unknown):value is CarouselCount {
  return typeof value==='number' && carouselCounts.some(count=>count===value);
}

// Keep the planning export compatible while both image and mixed-media
// carousels share the same supported card counts.
export function isCarouselPlanCount(value:unknown):value is CarouselCount {
  return isCarouselCount(value);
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

export function validStoryCrop(value:unknown):value is StoryCrop {
  if(!value||typeof value!=='object'||Array.isArray(value)||!exactKeys(value,['x','y','width','height']))return false;
  const crop=value as StoryCrop;
  return [crop.x,crop.y,crop.width,crop.height].every(n=>Number.isSafeInteger(n)&&n>=0&&n<=1000)&&
    crop.width>=20&&crop.height>=20&&crop.x+crop.width<=1000&&crop.y+crop.height<=1000;
}

// Binding is checked both after planning and before paid generation. IDs refer to
// original uploaded assets; previews never replace or identify the originals.
export function validStoryReferences(plan:StoryPlan,references:readonly StoryReferenceInput[]):boolean {
  if(plan.version!==3)return true;
  if(!Array.isArray(references)||references.length>10||
    references.some(ref=>!ref||!referenceId(ref.id)||!['subject','style'].includes(ref.purpose))||
    new Set(references.map(ref=>ref.id)).size!==references.length||
    !Array.isArray(plan.referenceRoles)||plan.referenceRoles.length!==references.length)return false;
  const inputs=new Map(references.map(ref=>[ref.id,ref]));
  if(plan.campaignLogo&&!inputs.has(plan.campaignLogo.referenceId))return false;
  if(plan.referenceRoles.some(ref=>!inputs.has(ref.referenceId)||
    (inputs.get(ref.referenceId)?.purpose==='style'&&ref.role!=='style')))return false;
  return plan.cards.every(card=>(card.referenceIds??[]).every(id=>inputs.has(id))&&
    (card.protectedRegions??[]).every(region=>inputs.get(region.referenceId)?.purpose==='subject'));
}

export function carouselPlanWarnings(plan:StoryPlan):string[] {
  if(plan.version!==3)return [];
  const warnings:string[]=[];
  const cards=plan.cards;
  if(plan.compositionPolicy!=='fixed'&&cards.length>=3&&(new Set(cards.map(card=>card.composition)).size<2||
    cards.some((card,index)=>index>=2&&card.composition===cards[index-1].composition&&card.composition===cards[index-2].composition&&
      card.primarySkill===cards[index-1].primarySkill&&card.primarySkill===cards[index-2].primarySkill)))warnings.push('repeated-composition');
  // Compare whole public lines and concrete purchase terms across distinct cards.
  // Recurring brand names, palettes and repeated words within a card are expected.
  const seen=new Set<string>();
  const repeats=cards.some(card=>{
    const lines=[card.caption,card.body??''].map(line=>line.normalize('NFKC').toLowerCase().replace(/\s+/g,' ').trim());
    const terms=lines.join(' ').match(/(?:₩\s*[\d,]+|[\d,]+\s*krw\b|[\d,]+\s*원|당일\s*(?:로켓\s*)?배송|same[- ]day delivery)/gi)??[];
    const keys=new Set([...(card.body?.trim()&&lines[1].length>=12?[lines[1]]:[]),...terms.map(term=>term.replace(/[,\s]/g,''))]);
    for(const key of keys){
      if(seen.has(key))return true;
      seen.add(key);
    }
    return false;
  });
  if(repeats)warnings.push('repeated-copy');
  if(plan.referenceRoles?.some(ref=>ref.role==='before-after'&&!cards.some(card=>
    card.protectedRegions?.some(region=>region.kind==='before-after'&&region.referenceId===ref.referenceId))))warnings.push('unused-before-after');
  return warnings;
}

export function validStoryPlan(value:unknown,expectedCount?:number|'auto',expectedStyle?:CarouselStyle):value is StoryPlan {
  if(!value || typeof value!=='object' || Array.isArray(value) ||
    (expectedStyle!==undefined&&!isCarouselStyle(expectedStyle))) return false;
  const plan=value as StoryPlan;
  const style=(value as {style?:unknown}).style;
  const v3=plan.version===3,richer=plan.version===2||v3,validCount=richer?isCarouselPlanCount:isCarouselCount;
  if(expectedCount==='auto'&&v3)expectedCount=undefined;
  if((expectedCount!==undefined&&!validCount(expectedCount)) ||
    !exactKeys(plan,v3?['version','style','continuity','cards','referenceRoles','compositionPolicy',...(Object.hasOwn(plan,'photoTheme')?['photoTheme']:[]),...(Object.hasOwn(plan,'copyChoice')?['copyChoice']:[]),...(Object.hasOwn(plan,'campaignLogo')?['campaignLogo']:[])]:richer?['version','style','continuity','cards']:['continuity','cards']) ||
    (expectedStyle!==undefined&&(!richer||(expectedStyle!=='auto'&&plan.style!==expectedStyle))) ||
    (richer&&(!isCarouselStyle(style)||style==='auto')) ||
    !shortText(plan.continuity,320) || !Array.isArray(plan.cards) || !validCount(plan.cards.length) ||
    (expectedCount!==undefined&&plan.cards.length!==expectedCount)) return false;
  if(v3&&(!['varied','fixed'].includes(plan.compositionPolicy??'')||!Array.isArray(plan.referenceRoles)||plan.referenceRoles.length>10||
    plan.referenceRoles.some(ref=>!ref||typeof ref!=='object'||Array.isArray(ref)||!exactKeys(ref,['referenceId','role','summary',...(Object.hasOwn(ref,'productGroup')?['productGroup']:[]),...(Object.hasOwn(ref,'photoUse')?['photoUse']:[])])||
      (Object.hasOwn(ref,'photoUse')&&!retailPhotoUses.includes(ref.photoUse!))||
      (ref.productGroup!=null&&(ref.role!=='subject'||!Number.isInteger(ref.productGroup)||ref.productGroup<1||ref.productGroup>10))||
      !referenceId(ref.referenceId)||!storyReferenceRoles.some(role=>role===ref.role)||!shortText(ref.summary,180))||
    new Set(plan.referenceRoles.map(ref=>ref.referenceId)).size!==plan.referenceRoles.length))return false;
  if(Object.hasOwn(plan,'photoTheme')){
    const t=plan.photoTheme;
    if(!t||!exactKeys(t,['accent','ink','typeface'])||![t.accent,t.ink].every(x=>typeof x==='string'&&/^#[0-9a-f]{6}$/i.test(x))||!['serif','sans'].includes(t.typeface))return false;
  }
  if(Object.hasOwn(plan,'copyChoice')){
    const choice=plan.copyChoice;
    if(!choice||!exactKeys(choice,['signature','benefit','lead','goal','invitation'])||
      !shortText(choice.signature,60)||!shortText(choice.benefit,60)||!['signature','benefit'].includes(choice.lead)||
      !['buy','consult','donate','book','apply','other','awareness'].includes(choice.goal)||
      !shortText(choice.invitation,60,choice.goal==='awareness'))return false;
  }
  const photoPlan=plan.cards.some(card=>card&&Object.hasOwn(card,'photoLayout'));
  const references=new Map(plan.referenceRoles?.map(ref=>[ref.referenceId,ref])??[]);
  if(plan.campaignLogo!=null){
    const logo=plan.campaignLogo;
    if(typeof logo!=='object'||!exactKeys(logo,['referenceId','crop'])||!validStoryCrop(logo.crop)||
       !['subject','mixed','style'].includes(references.get(logo.referenceId)?.role??''))return false;
  }
  return plan.cards.every((card,index)=>{
    if(!card || typeof card!=='object' || Array.isArray(card) ||
      !exactKeys(card,v3?['scene','caption','body','purpose','layout','motion','primarySkill','accentSkills','composition','modelPolicy','referenceIds','protectedRegions',...(photoPlan?['photoLayout']:[]),...(Object.hasOwn(card,'actionType')?['actionType']:[])]:richer?['scene','caption','body','purpose','layout','motion']:['scene','caption']) ||
      !shortText(card.scene,360) || !shortText(card.caption,richer?60:80)) return false;
    if(!richer)return true;
    const purposeAllowed=index===0?card.purpose==='hook':index===plan.cards.length-1
      ?card.purpose==='cta'||card.purpose==='closing'
      :['explain','benefit','evidence','scene'].some(purpose=>purpose===card.purpose);
    if(!purposeAllowed||!['immersive','editorial'].some(layout=>layout===card.layout)||
      !shortText(card.body,140,true)||!shortText(card.motion,120,true))return false;
    if(!v3)return true;
    const original=card.photoLayout==='original'||card.photoLayout==='silent';
    if(photoPlan&&(!['original','silent','type','scene'].includes(card.photoLayout??'')||
      (card.photoLayout==='scene'&&index===plan.cards.length-1)||
      (original?!Array.isArray(card.protectedRegions)||!card.protectedRegions.length||!card.protectedRegions.every(region=>['product','accessory'].includes(region?.kind)):
        card.photoLayout==='type'&&card.protectedRegions?.length)))return false;
    if(Object.hasOwn(card,'actionType')&&!['still','run','carry','handling','action'].includes(card.actionType??''))return false;
    if(typeof card.primarySkill!=='string'||!recipeIds.has(card.primarySkill)||
      !Array.isArray(card.accentSkills)||card.accentSkills.length>2||card.accentSkills.some(id=>typeof id!=='string'||!recipeIds.has(id)||id===card.primarySkill)||
      new Set(card.accentSkills).size!==card.accentSkills.length||!storyCompositions.some(value=>value===card.composition)||
      !['preserve','new','none'].includes(card.modelPolicy??'')||!Array.isArray(card.referenceIds)||card.referenceIds.length>10||
      card.referenceIds.some(id=>!references.has(id))||new Set(card.referenceIds).size!==card.referenceIds.length||
      !Array.isArray(card.protectedRegions)||card.protectedRegions.length>(original?4:2)||
      new Set(card.protectedRegions.map(region=>JSON.stringify(region))).size!==card.protectedRegions.length||
      new Set(card.protectedRegions.filter(region=>region?.kind==='before-after').map(region=>region.referenceId)).size!==
        card.protectedRegions.filter(region=>region?.kind==='before-after').length)return false;
    return card.protectedRegions.every(region=>{
      if(!region||typeof region!=='object'||Array.isArray(region)||!exactKeys(region,['referenceId','kind','crop'])||
        !card.referenceIds?.includes(region.referenceId)||!['before-after','identity','document','package','product','accessory'].includes(region.kind)||!validStoryCrop(region.crop))return false;
      const role=references.get(region.referenceId)?.role;
      if(region.kind==='product'||region.kind==='accessory')return original&&(role==='subject'||role==='mixed');
      if(region.kind==='package')return card.protectedRegions?.length===1&&(role==='subject'||role==='mixed');
      return role!=='style'&&role!=='model'&&(region.kind!=='before-after'||role==='before-after'||role==='mixed');
    });
  }) && new Set(plan.cards.map(card=>card.scene.trim())).size===plan.cards.length;
}

// An older server can return a valid v3 plan without the negotiated photo layout.
// Only a single unambiguous standalone subject can stand in for a missing crop.
export function protectProductDraft(plan:StoryPlan):StoryPlan{
  if(plan.cards.every(card=>card.photoLayout))return plan;
  const roles=new Map(plan.referenceRoles?.map(ref=>[ref.referenceId,ref.role]));
  const candidates=plan.referenceRoles?.filter(ref=>ref.role==='subject')??[];
  return {...plan,cards:plan.cards.map((card,index)=>{
    const closing=index===plan.cards.length-1;
    const selected=(card.referenceIds??[]).filter(id=>roles.get(id)==='subject');
    if(!closing&&(card.modelPolicy!=='none'||card.protectedRegions?.length))return {...card,photoLayout:'scene'};
    const id=selected.length===1?selected[0]:candidates.length===1?candidates[0].referenceId:undefined;
    if(!id||card.protectedRegions?.length)return {...card,photoLayout:closing?'type':'scene',...(closing?{protectedRegions:[]}: {})};
    return {...card,photoLayout:'original',referenceIds:[id],protectedRegions:[{kind:'product',referenceId:id,crop:{x:0,y:0,width:1000,height:1000}}]};
  })};
}
