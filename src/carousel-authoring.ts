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

function openingCaption(line:string):string|undefined {
 const labelled=/^\s*(?:제목|헤드라인|headline|caption)\s*[:：]\s*(.+?)\s*$/iu.exec(line);
 if(labelled)return labelled[1].length<=60?labelled[1]:undefined;
 // A quotation by itself can describe a prop or graphic. Require a headline
 // instruction or a standalone quoted line at the start of the first card.
 const quoted=/^\s*(?:“([^”]+)”|"([^"]+)"|‘([^’]+)’)\s*(.*)$/u.exec(line);
 if(!quoted)return;
 const tail=quoted[4];
 if(tail && !/^(?:(?:을|를|이라고|라고)\s*)?(?:(?:첫\s*장\s*)?(?:제목|헤드라인)(?:으로|에)\s*(?:써|쓰|사용|넣|표시|배치|적어)|크게\s*(?:넣|표시|써|배치))[^.!?。]*(?:[.!?。]|$)/u.test(tail))return;
 if(/(?:말고|대신|제외|마세요|않|넣지|쓰지|사용하지|표시하지|빼고)/u.test(tail.split(/[.!?。]/u)[0]))return;
 const value=quoted[1]??quoted[2]??quoted[3];
 return value.length<=60?value:undefined;
}

function requestedOpening(text:string){
 const candidates=new Set<string>();
 let awaitingFirstLine=false;
 for(const line of text.split(/\r?\n/)){
  const match=heading.exec(line);
  if(match)awaitingFirstLine=Number(match[1]??match[2])===1;
  if(!awaitingFirstLine)continue;
  const content=(match?match[3]??'':line).trim();
  if(!content)continue;
  const value=openingCaption(content);
  if(value)candidates.add(value);
  awaitingFirstLine=false;
 }
 return candidates.size===1?[...candidates][0]:undefined;
}

export function reviewOpeningCopy(plan:StoryPlan,notes:string):StoryPlan {
 const first=plan.cards[0];
 if(!first)return plan;
 const caption=requestedOpening(notes)??first.caption;
 const normalized=(value:string)=>value.normalize('NFC').replace(/[\s.,!?。]+/gu,'').toLowerCase();
 const duplicate=!!first.body && normalized(first.body)===normalized(caption) && !notes.includes(first.body.trim());
 if(caption===first.caption&&!duplicate)return plan;
 return {...plan,cards:[{...first,caption,body:duplicate?'':first.body},...plan.cards.slice(1)]};
}

export function promptCardCount(prompt:string,extra:string,description=''){
 const {cards,overview}=sections(prompt);
 for(const lines of cards.values())for(const line of lines)authoredField(line);
 const count=carouselQuantity(overview.join('\n'));
 const requested=count==='auto'?carouselQuantity(extra,cards.size?'':description):count;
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
  const explicitOpening=i===0?openingCaption((cards.get(1)??[]).find(line=>line.trim())??''):undefined;
  const next=explicitOpening?{...card,caption:explicitOpening}:{...card};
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
