import {isIP} from 'node:net';
// One minute of requests is counted per visitor, under a ceiling for everyone.
// Cloudflare, in front of Render, sets cf-connecting-ip itself, so a visitor cannot choose it.
// x-forwarded-for can be forged and is ignored. Without a valid address every
// request counts as the same visitor. Addresses are kept in memory for one minute only.
export function requestLimit({now=Date.now,visitor={requests:600,logins:20},everyone={requests:6000,logins:300}}={}){
 let started=now(),total={requests:0,logins:0},visitors=new Map();
 const over=(count,max,isLogin)=>++count.requests>max.requests||(isLogin&&++count.logins>max.logins);
 return (req,isLogin)=>{
  if(now()-started>=60_000){started=now();total={requests:0,logins:0};visitors=new Map();}
  const address=req.headers['cf-connecting-ip'],key=isIP(address??'')?address:'';
  const count=visitors.get(key)??{requests:0,logins:0};visitors.set(key,count);
  // A blocked visitor must not use up the ceiling that everyone shares.
  return !over(count,visitor,isLogin)&&!over(total,everyone,isLogin);
 };
}
