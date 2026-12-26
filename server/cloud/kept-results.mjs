import {createHash} from 'node:crypto';
import {ApiFailure} from '../generation-service.mjs';
import {KEPT_RESULT_DAYS} from '../../src/kept-days.mjs';

// 완성한 모션 영상과 상세페이지(긴 이미지)를 며칠 동안 다시 받을 수 있게 남긴다.
// 중심은 손님의 휴대폰 저장이고, 이곳은 저장을 놓쳤을 때를 위한 짧은 보관이다. 기한은 src/kept-days.mjs 한 곳에서 정한다.
const fail=(code,status=503)=>{throw new ApiFailure(code,status);};
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
const kinds={motion:'video/mp4',detail:'image/jpeg'};
export const keptLimits={file:30_000_000,/** 회원 한 사람 */member:50_000_000,/** 보관함 전체. 나머지는 새 광고 제작에 남겨 둔다. */total:limit=>Math.floor(limit*5/9),/** 저장 공간 전체에서 이만큼 차면 더 받지 않는다. */bucket:limit=>limit-200_000_000};
/** 설명(이름과 작은 표지)의 최대 크기. 무늬가 많은 광고의 표지는 12만 자까지 나온다. */
const notes=300_000;
const idPattern=/^[A-Za-z0-9_-]{8,80}$/,hashPattern=/^[a-f0-9]{64}$/;
const view=r=>({id:r.id,kind:r.kind,name:r.name,thumb:r.thumb??undefined,bytes:r.bytes,sha256:r.sha256,saved:r.saved_at!==null,createdAt:new Date(r.created_at).toISOString(),expiresAt:new Date(r.expires_at).toISOString()});

async function receive(req,max){
 if(req.headers['content-type']!=='application/octet-stream')fail('INVALID_RESULT',415);
 if(Number(req.headers['content-length']??0)>max)fail('REQUEST_TOO_LARGE',413);
 const parts=[];let size=0;
 for await(const part of req){size+=part.length;if(size>max)fail('REQUEST_TOO_LARGE',413);parts.push(part);}
 return Buffer.concat(parts);
}
/** 본문: 설명 길이(4바이트) + 설명(JSON) + 파일. 광고 이름이 주소나 접속 기록에 남지 않게 본문에 담는다. */
function unpack(body){
 const length=body.length>4?body.readUInt32BE(0):0;
 if(!length||length>notes||body.length<=4+length)fail('INVALID_RESULT',400);
 try{return {meta:JSON.parse(body.subarray(4,4+length).toString('utf8')),file:body.subarray(4+length)};}catch{fail('INVALID_RESULT',400);}
}

export class KeptResults {
 constructor({db,storage,transaction}){this.db=db;this.storage=storage;this.transaction=transaction;this.uploads=new Set();}
 async initialize(){
  await this.db.exec(`CREATE TABLE IF NOT EXISTS kept_results (
   user_id text NOT NULL REFERENCES users(id), id text NOT NULL, kind text NOT NULL CHECK(kind IN ('motion','detail')),
   name text NOT NULL, thumb text, path text NOT NULL, sha256 text NOT NULL, bytes integer NOT NULL CHECK(bytes>0),
   created_at timestamptz NOT NULL DEFAULT now(), expires_at timestamptz NOT NULL, saved_at timestamptz,
   PRIMARY KEY(user_id,id));
   CREATE INDEX IF NOT EXISTS kept_results_expiry ON kept_results(expires_at);`);
  return this;
 }
 list(user){return this.db.prepare('SELECT * FROM kept_results WHERE user_id=? AND expires_at>now() ORDER BY created_at DESC').all(user);}
 async one(user,id){return await this.db.prepare('SELECT * FROM kept_results WHERE user_id=? AND id=? AND expires_at>now()').get(user,id)??fail('RESULT_NOT_FOUND',404);}
 /** 이미지 전용으로 만들어 둔 비공개 보관함이 영상도 받게 한다. */
 async acceptVideo(){
  if(this.ready)return;
  const path='/storage/v1/bucket/'+this.storage.bucket,res=await this.storage.call(path);
  if(!res.ok)fail('RESULT_STORAGE_UNAVAILABLE');
  const info=await res.json(),allowed=info.allowed_mime_types;
  if(info.public!==false)fail('SUPABASE_PRIVATE_BUCKET_REQUIRED');
  if(Array.isArray(allowed)&&!allowed.includes('video/mp4')){
   const changed=await this.storage.call(path,{method:'PUT',body:{id:this.storage.bucket,name:this.storage.bucket,public:false,file_size_limit:info.file_size_limit??40000000,allowed_mime_types:[...allowed,'video/mp4']}});
   if(!changed.ok)fail('RESULT_STORAGE_UNAVAILABLE');
  }
  this.ready=true;
 }
 /** 자리가 모자라면 휴대폰에 이미 저장한 것부터 오래된 순서로 비운다. 저장하지 않은 것은 지우지 않는다. */
 async makeRoom(user,id,bytes){
  const mine=(await this.list(user)).filter(r=>r.id!==id),sum=async sql=>Number((await this.db.prepare(sql).get()).n);
  let used=mine.reduce((n,r)=>n+r.bytes,0);
  for(const row of mine.filter(r=>r.saved_at!==null).reverse()){if(used+bytes<=keptLimits.member)break;await this.drop(user,row);used-=row.bytes;}
  if(used+bytes>keptLimits.member)return false;
  const limit=this.storage.limitBytes;
  return await sum('SELECT COALESCE(SUM(bytes),0) n FROM kept_results')+bytes<=keptLimits.total(limit)&&await sum('SELECT COALESCE(SUM(bytes),0) n FROM storage_objects')+bytes<=keptLimits.bucket(limit);
 }
 async drop(user,row){
  await this.db.prepare('DELETE FROM kept_results WHERE user_id=? AND id=?').run(user,row.id);
  if(!await this.db.prepare('SELECT 1 FROM kept_results WHERE user_id=? AND path=?').get(user,row.path))await this.db.prepare('UPDATE storage_objects SET expires_at=now() WHERE user_id=? AND path=?').run(user,row.path);
 }
 async put(user,meta,bytes){
  const {id,kind,name,thumb}=meta??{};
  if(!idPattern.test(id??'')||!Object.hasOwn(kinds,kind)||typeof name!=='string'||name.length>80||thumb!==undefined&&(typeof thumb!=='string'||thumb.length>250_000||!/^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(thumb)))fail('INVALID_RESULT',400);
  const real=kind==='motion'?bytes.subarray(4,8).toString('latin1')==='ftyp':bytes[0]===0xff&&bytes[1]===0xd8&&bytes[2]===0xff;
  if(!real)fail('INVALID_RESULT',400);
  const hash=sha(bytes),old=await this.db.prepare('SELECT * FROM kept_results WHERE user_id=? AND id=? AND expires_at>now()').get(user,id);
  if(old?.sha256===hash)return {state:'kept',result:view(old)};
  if(!await this.makeRoom(user,id,bytes.length))return {state:'full'};
  await this.acceptVideo();
  const path=await this.storage.put(user,hash+(kind==='motion'?'.mp4':'.jpeg'),bytes,kinds[kind],{immutable:true});
  const row=await this.transaction(async()=>{
   // 같은 작업을 고쳐 다시 완성하면 새 파일로 바꾸고 기한도 새로 준다.
   if(old)await this.drop(user,old);
   const next=await this.db.prepare(`INSERT INTO kept_results(user_id,id,kind,name,thumb,path,sha256,bytes,expires_at) VALUES(?,?,?,?,?,?,?,?,now()+make_interval(days=>?))
    ON CONFLICT(user_id,id) DO UPDATE SET kind=excluded.kind,name=excluded.name,thumb=excluded.thumb,path=excluded.path,sha256=excluded.sha256,bytes=excluded.bytes,created_at=now(),expires_at=excluded.expires_at,saved_at=NULL RETURNING *`)
    .get(user,id,kind,name,thumb??null,path,hash,bytes.length,KEPT_RESULT_DAYS);
   await this.db.prepare('UPDATE storage_objects SET expires_at=greatest(expires_at,?::timestamptz) WHERE user_id=? AND path=?').run(next.expires_at,user,path);
   return next;
  });
  return {state:'kept',result:view(row)};
 }
 async remove(user,id){await this.drop(user,await this.one(user,id));return {removed:true};}
 async saved(user,id){await this.db.prepare('UPDATE kept_results SET saved_at=COALESCE(saved_at,now()) WHERE user_id=? AND id=?').run(user,id);return {saved:true};}
 /** 기한이 지난 목록을 지운다. 파일은 storage_objects 의 같은 기한으로 지워진다. */
 async expire(user){await this.db.prepare('DELETE FROM kept_results WHERE user_id=? AND expires_at<=now()').run(user);}
 async erase(user){await this.db.prepare('DELETE FROM kept_results WHERE user_id=?').run(user);}

 /** http 서버가 로그인과 회원 확인을 마친 요청만 넘긴다. */
 async handle({user,req,res,path,send,cors}){
  const at=/^\/api\/results(?:\/([A-Za-z0-9_-]{8,80})\/(file|saved|remove))?$/.exec(path);
  if(!at)fail('NOT_FOUND',404);
  const [,id,action]=at,get=req.method==='GET',post=req.method==='POST';
  if(get&&!id)return send(res,200,{days:KEPT_RESULT_DAYS,results:(await this.list(user.id)).map(view)},cors);
  if(post&&!id){
   // 새 광고 주문이 쓰는 본문 자리를 차지하지 않게 따로 받는다. 한 회원이 한 번에 하나씩, 서버 전체에서 두 개까지다.
   if(this.uploads.has(user.id)||this.uploads.size>=2)fail('SERVER_BUSY',429);
   this.uploads.add(user.id);
   try{
    const {meta,file}=unpack(await receive(req,keptLimits.file+notes+4));
    return send(res,200,await this.put(user.id,meta,file),cors);
   }finally{this.uploads.delete(user.id);}
  }
  if(get&&action==='file'){
   const row=await this.one(user.id,id),bytes=await this.storage.get(user.id,row.path);
   res.writeHead(200,{'Content-Type':kinds[row.kind],'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Content-Length':bytes.length,...(cors?{'Access-Control-Allow-Origin':cors,Vary:'Origin'}:{})});
   res.end(bytes);return;
  }
  if(post&&action==='saved')return send(res,200,await this.saved(user.id,id),cors);
  if(post&&action==='remove')return send(res,200,await this.remove(user.id,id),cors);
  fail('NOT_FOUND',404);
 }
}
