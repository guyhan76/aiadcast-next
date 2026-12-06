import {imageCredits} from './pricing.ts';
export const batchCounts = [1,2,3,4,5,6,7,8,9,10] as const;
export function isImageCount(value:unknown):value is typeof batchCounts[number] {
 return typeof value==='number' && batchCounts.some(count=>count===value);
}
export type BatchWallet = {available:number; credits?:{available:number}; unlimited?:boolean};
export function batchPrice(wallet:BatchWallet, count:number) {
 if (!isImageCount(count)) throw Error('INVALID_IMAGE_COUNT');
 const tickets=wallet.available, credits=wallet.credits?.available;
 if (!Number.isSafeInteger(tickets)||tickets<0||credits===undefined||!Number.isSafeInteger(credits)||credits<0) throw Error('INVALID_WALLET');
 const admin=wallet.unlimited===true;
 const ticketsUsed=admin?0:Math.min(count,tickets);
 const creditsUsed=admin?0:(count-ticketsUsed)*imageCredits;
 return {version:1,count,admin,tickets,credits,ticketsUsed,creditsUsed,ticketsAfter:tickets-ticketsUsed,creditsAfter:credits-creditsUsed};
}
export type BatchPrice=ReturnType<typeof batchPrice>;
export type AdBatch={id:string;count:number;savedSlots?:number[]};
export function validBatch(batch:AdBatch|undefined):batch is AdBatch {
 return !!batch && /^ads-[a-f0-9]{64}$/.test(batch.id) && isImageCount(batch.count);
}
