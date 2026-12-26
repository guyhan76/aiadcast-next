import {apiIdentity} from './api-origin';
import {apiRequest,ApiRequestFailure} from './generation-client';
import {betaSession,type BetaSession} from './beta-session';
export type Capabilities={email:{enabled:boolean};password?:{enabled:boolean;test:true;adminReady:boolean;adminEmail:string};checkout:{enabled:boolean;test:true;currency:'KRW'}};
export type EmailRequest={requestId:string;pollToken:string;expires:number};
export type TestOrder={unit?:'legacy-ticket'|'credit-v2';policy?:string;providerStatus?:string;id:string;pack:string;credits:number;amount:number;currency:'KRW';state:'pending'|'verified'|'paid'|'canceled';created:number;test:true;checkoutUrl?:string;receipt?:{verified:true;grantedCredits:number;balance:number}};
const exchanges=new Map<string,Promise<{state:'pending'|'verified';session?:BetaSession}>>();
window.addEventListener('aiadcast-session-change',()=>{exchanges.clear();for(const key of Object.keys(sessionStorage))if(key.startsWith('aiadcast.email-request:'))sessionStorage.removeItem(key);});
export function exchangeEmail(request:EmailRequest){
 const key=JSON.stringify([apiIdentity(),betaSession()?.token,request.requestId,request.pollToken]);
 let p=exchanges.get(key);
 if(!p){p=apiRequest<{state:'pending'|'verified';session?:BetaSession}>('/api/auth/email/exchange',request);exchanges.set(key,p);const clear=()=>{if(exchanges.get(key)===p)exchanges.delete(key);};void p.then(result=>{if(result.state==='pending')clear();},clear);}
 return p;
}
export function accountError(error:unknown,ko:boolean){
 const code=error instanceof ApiRequestFailure?error.code:'';
 const messages:Record<string,[string,string]>={
  SKU_RETIRED:['이전 상품은 새로 주문할 수 없습니다. 최신 상품을 선택해주세요. 기존 주문은 내역에서 확인할 수 있습니다.','This old product is retired. Choose a current pack; existing orders remain available in history.'],
  PURCHASE_NOT_VERIFIED:['지급 내역을 아직 확인하지 못했습니다. 새 결제 없이 다시 확인해주세요.','Credits are not verified yet. Recheck without starting another payment.'],
  EMAIL_RATE_LIMIT:['잠시 후 다시 요청해주세요.','Please wait before requesting another email.'],
  RATE_LIMITED:['잠시 후 다시 시도해주세요.','Please try again shortly.'],
 AUTH_RATE_LIMIT:['로그인 시도가 많습니다. 10분 후 다시 시도해주세요.','Too many sign-in attempts. Try again in 10 minutes.'],
 INVALID_CREDENTIALS:['이메일과 비밀번호를 확인해주세요.','Check your email and password.'],
 INVALID_PASSWORD:['비밀번호는 8~128자로 입력해주세요.','Use a password between 8 and 128 characters.'],
 INVALID_EMAIL:['이메일 주소를 확인해주세요.','Check your email address.'],
 ACCOUNT_EXISTS:['이미 가입된 계정입니다. 로그인해주세요.','This account already exists. Please sign in.'],
 ADMIN_LOGIN_REQUIRED:['관리자 계정은 관리자 로그인을 이용해주세요.','Use administrator sign-in for this account.'],
 PASSWORD_SIGNUP_CLOSED:['비밀번호 가입은 받지 않습니다. Google, 카카오 또는 이메일로 가입해주세요.','Password signup is closed. Sign up with Google, Kakao or email.'],
 TEST_AUTH_UNAVAILABLE:['테스트 가입·로그인이 현재 비활성화되어 있습니다.','Test registration and sign-in are currently disabled.'],
  EMAIL_LINK_INVALID:['인증 링크가 만료되었습니다. 원래 화면에서 다시 요청해주세요.','This link expired. Request a new email on your original device.'],
  EMAIL_REQUEST_INVALID:['인증 시간이 지났습니다. 인증메일을 다시 받아주세요.','Verification expired. Request a new email.'],
  BETA_ALLOCATION_EXCEEDED:['지금은 새로 가입할 수 없습니다. 잠시 후 다시 시도하거나 고객센터로 문의해주세요.','New sign-ups are paused right now. Please try again later or contact support.'],
  AUTH_REQUIRED:['다시 로그인해주세요. 작성한 광고는 유지됩니다.','Please sign in again. Your ad is kept.'],
  ORDER_EXPIRED:['결제창이 만료되었습니다. 앱에서 이용권을 다시 선택해주세요.','Checkout expired. Select your credits again in the app.'],
  PAYMENT_UNCERTAIN:['결제 상태를 확인 중입니다. 다시 결제하지 말고 상태를 확인해주세요.','Payment status is uncertain. Check the status before paying again.'],
  DEMO_DECLINED:['체험 결제를 실패 처리했습니다. 이용권은 추가되지 않았습니다.','Simulated checkout failed. No credits were added.'],
  PAYMENT_MISMATCH:['결제 정보를 확인하지 못했습니다. 이용권은 추가되지 않았습니다.','Payment details did not match. No credits were added.'],
 };
 return messages[code]?.[ko?0:1]??(ko?'연결하지 못했습니다. 입력 내용은 유지됩니다. 잠시 후 다시 시도해주세요.':'Could not connect. Your input is kept. Please try again.');
}
export function readSession<T>(key:string):T|undefined{try{return JSON.parse(sessionStorage.getItem(key)??'null')??undefined;}catch{return undefined;}}

