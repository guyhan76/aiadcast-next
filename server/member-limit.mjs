// The administrator overview reads every member in one bounded query (200 at most),
// so the member limit must never exceed what that screen can show.
const DEFAULT_MEMBER_LIMIT=20,MAXIMUM_MEMBER_LIMIT=200;
export function memberLimitFromEnv(env=process.env){
 const raw=env.AIADCAST_MEMBER_LIMIT;
 if(raw===undefined||raw==='')return DEFAULT_MEMBER_LIMIT;
 const value=/^\d{1,3}$/.test(raw)?Number(raw):NaN;
 if(!(value>=DEFAULT_MEMBER_LIMIT&&value<=MAXIMUM_MEMBER_LIMIT))throw Error('INVALID_BETA_CONFIG');
 return value;
}
