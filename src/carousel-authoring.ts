import {carouselQuantity} from './carousel-quantity.ts';
import type {StoryPlan} from './story-carousel.ts';

export const carouselPromptLimit=6000;

// Numbered headings are card positions. A separate "4 cards" is a total.
const heading=/^\s*(?:(\d+)\s*(?:번\s*)?(?:장|카드)|(?:card|slide)\s+(\d+))\s*(?:$|[:：—–-]\s*(.*)$)/iu;
function sections(text:string){
 const cards=new Map<number,string[]>();
 const overview:string[]=[];
 let current:string[]|undefined;
 for(const line of text.split(/\r?\n/)){
  const match=heading.exec(line);
  if(match){
   const number=Number(match[1]??match[2]);
   if(number<1||number>10||cards.has(number))throw Error('INVALID_IMAGE_COUNT');
   current=[match[3]??''];cards.set(number,current);
  }else if(current)current.push(line);
  else overview.push(line);
 }
 return {cards,overview};
}

function authoredField(line:string){
   const m=/^\s*(제목|헤드라인|문구|본문|짧은 설명|장면|연출|headline|caption|body|scene)\s*[:：]\s*(.+?)\s*$/iu.exec(line);
   if(!m)return null;
   const field:'scene'|'body'|'caption'=/^(?:장면|연출|scene)$/iu.test(m[1])?'scene':/^(?:본문|짧은 설명|body)$/iu.test(m[1])?'body':'caption';
   if(m[2].length>({caption:60,body:140,scene:360}[field]))throw Error('CAROUSEL_PROMPT_LINE_TOO_LONG');
   return {field,value:m[2]};
}
export function promptCardCount(prompt:string,extra:string){
 const {cards,overview}=sections(prompt);
 for(const lines of cards.values())for(const line of lines)authoredField(line);
 const count=carouselQuantity(overview.join('\n'));
 const requested=count==='auto'?carouselQuantity(extra):count;
 if(!cards.size)return requested;
 if(cards.size===1&&!prompt.trim().includes('\n')&&/^\d+\s*장$/u.test(prompt.trim()))return carouselQuantity(prompt);
 const last=Math.max(...cards.keys());
 if(requested!=='auto'&&last>requested)throw Error('INVALID_IMAGE_COUNT');
 return requested==='auto'&&cards.size===last&&last>=2?last:requested;
}

// Honor verbatim fields in a labelled outline. Free-form language goes through
// the photo-aware planner, then the same editable review before rendering.
export function keepAuthoredLines(plan:StoryPlan,prompt:string):StoryPlan{
 const {cards}=sections(prompt);
 if([...cards.keys()].some(n=>n>plan.cards.length))throw Error('INVALID_IMAGE_COUNT');
 return {...plan,cards:plan.cards.map((card,i)=>{
  const next={...card};
  for(const line of cards.get(i+1)??[]){
   const parsed=authoredField(line);
   if(!parsed)continue;
   const {field,value}=parsed;
   if(field==='scene'&&next.scene!==value)delete next.actionType;
   next[field]=value;
  }
  return next;
 })};
}
