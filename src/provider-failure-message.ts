export function providerFailureMessage(code:string|null,language:string):string|null {
 const messages:Record<string,[string,string]>={
  MOTION_POSE_HELD:['동작 검수 보류 · 인물의 자세나 손발 접촉을 확인하지 못했습니다.','Action held for review · body position or contact could not be verified.'],
  MOTION_PRODUCT_HELD:['상품 검수 보류 · 착용하거나 사용 중인 상품이 원본과 일치하는지 확인하지 못했습니다.','Product held for review · the product in use could not be matched to the source photos.'],
  MOTION_REVIEW_UNAVAILABLE:['동작 검수를 완료하지 못했습니다.','The motion review could not be completed.'],
  AD_PRICE_NOT_SUPPLIED:['입력하지 않은 가격이 광고에 들어가 걸러냈습니다. 크레딧은 차감되지 않았습니다. 다시 만들어주세요.','The ad showed a price you did not supply, so it was held back. No credits were charged. Please create it again.'],
  DIMENSION_NO_SAFE_SPACE:['규격을 넣을 자리가 없어 광고를 완성하지 못했습니다. 크레딧은 차감되지 않았습니다. 다시 만들어주세요.','There was no clear space for the dimensions. No credits were charged. Please create it again.'],
  PROVIDER_BALANCE_EXHAUSTED:['공급사 잔액 소진으로 진행할 수 없습니다.','The provider has run out of credits. Generation cannot continue.'],
  PROVIDER_QUOTA_EXHAUSTED:['이미지 공급사의 잔액 또는 사용 한도에 도달했습니다. 관리자에게 확인을 요청해주세요. 자동 재시도하지 않습니다.','The image provider reports exhausted credits or a usage limit. Ask the administrator to check. No automatic retry.'],
  PROVIDER_TEMPORARY_RATE_LIMIT:['이미지 공급사의 일시 호출 제한입니다. 자동 재시도하지 않습니다. 잠시 후 상태를 확인해주세요.','The image provider is temporarily rate limiting requests. No automatic retry. Check the status later.'],
  PROVIDER_429_UNCLASSIFIED:['이미지 공급사가 요청을 제한했지만 세부 원인을 확인하지 못했습니다. 관리자에게 확인을 요청해주세요. 자동 재시도하지 않습니다.','The image provider rejected the request with HTTP 429, but the reason is unconfirmed. Ask the administrator to check. No automatic retry.']
 };
 if(code==='PROVIDER_RATE_LIMITED')code='PROVIDER_429_UNCLASSIFIED'; // Older servers used this code for every 429.
 return code&&messages[code]?messages[code][language==='en'?1:0]:null;
}
