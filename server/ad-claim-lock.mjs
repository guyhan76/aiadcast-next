import {industryDirections,productCategories} from '../src/industry.ts';

// Drafts saved by earlier app versions can still carry these stock lines as copy.
const stockLines=new Set(['일상에 더하는 새로운 가치','A distinctive everyday presence.','Details that make the difference.','Thoughtfully prepared for your everyday.',
 ...productCategories.flatMap(([category])=>industryDirections(category).flatMap(d=>[d.description,d.headline]))]);
const filled=value=>typeof value==='string'&&value.trim().length>0;
const isStock=value=>filled(value)&&[...stockLines].some(line=>value.trim()===line||value.trim().startsWith(line+' '));
const manual=request=>request.creativeDirection?.copyMode==='manual';
// Only copy the app filled in by itself can be a stock line; the customer's own text never is.
const stockCopy=request=>manual(request)||filled(request.productProfile?.material)?[]:[request.copy?.title,request.copy?.description].filter(isStock);

// The app files the description under a field named 소재 and derives the automatic
// public description from it, sometimes shortened. The original is the one source.
export function suppliedStatements(request){
 const material=request.productProfile?.material,copy=request.copy??{},stock=stockCopy(request);
 const values=[material,...(manual(request)?[copy.title,copy.description]:filled(material)?[]:[copy.description]),
  ...(request.attributes??[]).filter(a=>filled(a?.value)&&a.value!==material).map(a=>filled(a.name)?`${a.name}: ${a.value}`:a.value)];
 return [...new Set(values.filter(value=>filled(value)&&!stock.includes(value)).map(value=>value.trim()))];
}
// A label such as "선물용 쇼핑백" gives the page a subject but no benefit to list.
const sparse=statements=>statements.length===1&&statements[0].length<=30&&!/[,，·;。\n]|\.\s|\d/.test(statements[0]);
export function claimLockPrompt(request){
 const subject=request.subjectType==='service'?'service':'product',statements=suppliedStatements(request);
 const stock=stockCopy(request);
 const common='\nCLAIM LOCK (overrides every general instruction to write supporting copy, benefits, icons or feature groups): creativeDirection labels and descriptions, industry names, target audiences, marketing plans and production briefs are internal planning notes. Never print them or treat them as facts.'
  +(stock.length?` These lines are stock examples, not customer copy; do not print them: ${JSON.stringify(stock)}.`:'')
  +' "소재", "Material" and "서비스 내용" are internal field names: never print them as a label unless the customer\'s text itself names a physical material.';
 if(statements.length&&!sparse(statements))return common+` The complete list of facts the customer supplied is ${JSON.stringify(statements)}, plus anything stated in their own request text. This covers ALL advertising text, headlines and slogans included: each printed benefit, feature row, icon caption, material, performance, origin, delivery or certification statement must restate one item from it, with its conditions. Use fewer rows instead of filling a space with an unsupplied benefit.`;
 const known=statements.length?`THE CUSTOMER SUPPLIED ONLY A SHORT LABEL for this ${subject}: ${JSON.stringify(statements)}. Print it once at most.`:`NO DESCRIPTION WAS SUPPLIED for this ${subject}.`;
 const headline=manual(request)
  ? 'Print the supplied title and description as written and add no other advertising line.'
  : `You may add at most ONE short headline. It may greet the reader, name the occasion or play on the ${subject} name. It must not describe the ${subject} or its effect: no adjective, comparison or result such as 향긋한, 편안한, 편리하게, 효율적, 튼튼한, 신선한, fresh, cozy, convenient or efficient.`;
 return common+` ${known} The ONLY advertising text allowed on the page is the ${subject} name, that supplied text, supplied business fields, an explicitly requested call to action, and facts the customer states in their own request text. ${headline} Draw NO icon row, feature list, benefit badge, caption, second slogan or information panel. Do not turn what the reference photograph or an imagined scene shows into a claim. Fill the page with a large subject, light, colour and generous space; leave no empty panel or placeholder. Separately requested dimension labels follow their own rules.`;
}
