// The administrator screens read every member, a bounded group at a time, so the
// member limit must never exceed what those screens can show. Measured with 10,000 empty members:
// the list then takes 10-15 seconds, past the 15 seconds the screen waits.
const DEFAULT_MEMBER_LIMIT=20;
export const MAXIMUM_MEMBER_LIMIT=5000,MEMBERS_PER_READ=100;
export const memberGroups=members=>Array.from({length:Math.ceil(members.length/MEMBERS_PER_READ)},(_,i)=>members.slice(i*MEMBERS_PER_READ,(i+1)*MEMBERS_PER_READ));
/** 데이터베이스가 가득 차면 읽기만 되고 모든 저장이 멈춘다. Supabase 요금제가 주는 크기. 무료는 500MB다. */
export function databaseLimitFromEnv(env=process.env){
 const raw=env.AIADCAST_DATABASE_LIMIT_MB;
 if(raw===undefined||raw==='')return 500_000_000;
 const value=/^\d{3,6}$/.test(raw)?Number(raw):NaN;
 if(!(value>=500))throw Error('INVALID_BETA_CONFIG');
 return value*1_000_000;
}
export function memberLimitFromEnv(env=process.env){
 const raw=env.AIADCAST_MEMBER_LIMIT;
 if(raw===undefined||raw==='')return DEFAULT_MEMBER_LIMIT;
 const value=/^\d{1,4}$/.test(raw)?Number(raw):NaN;
 if(!(value>=DEFAULT_MEMBER_LIMIT&&value<=MAXIMUM_MEMBER_LIMIT))throw Error('INVALID_BETA_CONFIG');
 return value;
}
