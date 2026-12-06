// Read-only receipt confirmation after a delayed or interrupted POST.
// No retries of paid generation or credit reservations are performed here.
export const adBatchReceiptDelays=[0,1200,2200,3600,5400,7000] as const;

export function validAdBatchReceipt(value:unknown,id:string,count:number):boolean{
 if(!value||typeof value!=='object'||Array.isArray(value)||!/^ads-[a-f0-9]{64}$/.test(id)||!Number.isInteger(count)||count<1||count>10)return false;
 const response=value as {id?:unknown;jobs?:unknown};
 if(response.id!==id||!Array.isArray(response.jobs)||response.jobs.length!==count)return false;
 const jobIds=new Set<string>();
 return response.jobs.every((job:unknown,index:number)=>{
  if(!job||typeof job!=='object'||Array.isArray(job))return false;
  const j=job as {id?:unknown;projectId?:unknown};
  if(typeof j.id!=='string'||!j.id||jobIds.has(j.id)||j.projectId!==id+'-'+(index+1))return false;
  jobIds.add(j.id);return true;
 });
}

type RecoveryOptions={delays?:readonly number[];pause?:(ms:number)=>Promise<void>;assertCurrent?:()=>void};
const defaultPause=(ms:number)=>new Promise<void>(resolve=>setTimeout(resolve,ms));

export async function recoverAdBatchReceipt(
 id:string,count:number,read:()=>Promise<unknown>,retryable:(error:unknown)=>boolean,
 {delays=adBatchReceiptDelays,pause=defaultPause,assertCurrent=()=>{}}:RecoveryOptions={}
):Promise<boolean>{
 if(!delays.length)throw Error('INVALID_RECOVERY_POLICY');
 for(const delay of delays){
  assertCurrent();
  if(delay>0)await pause(delay);
  assertCurrent();
  try{
   const receipt=await read();
   assertCurrent();
   if(!validAdBatchReceipt(receipt,id,count))throw Error('INVALID_BATCH_RECEIPT');
   return true;
  }catch(error){
   assertCurrent();
   if(error instanceof Error&&error.message==='INVALID_BATCH_RECEIPT')throw error;
   if(!retryable(error))throw error;
  }
 }
 return false;
}
