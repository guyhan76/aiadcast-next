const unspecifiedPlanningLimit:[string,string]=['AI 구성 요청이 제한됐습니다. 관리자에게 운영 API 잔액과 호출 한도 확인을 요청해 주세요.','AI planning was limited. Ask the administrator to check the service’s API balance and rate limits.'];
export const planningLimitMessages:Record<string,[string,string]>={
 PROVIDER_QUOTA_EXHAUSTED:['AI 생성 잔여 한도가 소진되었습니다. 관리자에게 확인을 요청해 주세요.','The service’s AI generation quota has been exhausted. Please contact the administrator.'],
 PROVIDER_TEMPORARY_RATE_LIMIT:['AI 구성 요청이 일시적으로 제한됐습니다. 잠시 후 다시 시도해 주세요.','AI planning is temporarily rate limited. Please try again later.'],
 PROVIDER_429_UNCLASSIFIED:unspecifiedPlanningLimit,
 // Older planning APIs did not distinguish an exhausted balance from a temporary limit.
 PROVIDER_RATE_LIMITED:unspecifiedPlanningLimit
};

export function providerFailureMessage(code:string|null,language:string):string|null {
 const messages:Record<string,[string,string]>={
  MOTION_POSE_HELD:['동작 검수 보류 · 인물의 자세나 손발 접촉을 확인하지 못했습니다.','Action held for review · body position or contact could not be verified.'],
  MOTION_PRODUCT_HELD:['상품 검수 보류 · 착용하거나 사용 중인 상품이 원본과 일치하는지 확인하지 못했습니다.','Product held for review · the product in use could not be matched to the source photos.'],
  MOTION_REVIEW_UNAVAILABLE:['동작 검수를 완료하지 못했습니다.','The motion review could not be completed.'],
  PROVIDER_QUOTA_EXHAUSTED:['AI 이미지 생성 잔여 한도가 소진되었습니다. 관리자에게 API 잔액 또는 사용 한도 확인을 요청해 주세요.','The image provider reports exhausted credits or a usage limit. Ask the administrator to check. No automatic retry.'],
  PROVIDER_TEMPORARY_RATE_LIMIT:['이미지 공급사의 일시 호출 제한입니다. 자동 재시도하지 않습니다. 잠시 후 상태를 확인해주세요.','The image provider is temporarily rate limiting requests. No automatic retry. Check the status later.'],
  PROVIDER_429_UNCLASSIFIED:['이미지 공급사가 요청을 제한했지만 세부 원인을 확인하지 못했습니다. 관리자에게 확인을 요청해주세요. 자동 재시도하지 않습니다.','The image provider rejected the request with HTTP 429, but the reason is unconfirmed. Ask the administrator to check. No automatic retry.']
 };
 if(code==='PROVIDER_RATE_LIMITED')code='PROVIDER_429_UNCLASSIFIED'; // Older servers used this code for every 429.
 return code&&messages[code]?messages[code][language==='en'?1:0]:null;
}
