// The administrator screens read every member, a bounded group at a time, so the
// member limit must never exceed what those screens can show.
const DEFAULT_MEMBER_LIMIT=20;
export const MAXIMUM_MEMBER_LIMIT=1000,MEMBERS_PER_READ=100;
export const memberGroups=members=>Array.from({length:Math.ceil(members.length/MEMBERS_PER_READ)},(_,i)=>members.slice(i*MEMBERS_PER_READ,(i+1)*MEMBERS_PER_READ));
export function memberLimitFromEnv(env=process.env){
 const raw=env.AIADCAST_MEMBER_LIMIT;
 if(raw===undefined||raw==='')return DEFAULT_MEMBER_LIMIT;
 const value=/^\d{1,4}$/.test(raw)?Number(raw):NaN;
 if(!(value>=DEFAULT_MEMBER_LIMIT&&value<=MAXIMUM_MEMBER_LIMIT))throw Error('INVALID_BETA_CONFIG');
 return value;
}
