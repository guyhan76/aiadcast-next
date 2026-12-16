import {exhausted, rejectedShot} from './detail-page/shot-recovery.ts';
import {CircleAlert} from 'lucide-react';

const explanations = {
  DETAIL_SHOT_REJECTED: 'AI가 만든 사진이 검수를 통과하지 못했어요.',
  DETAIL_REVIEW_FAILED: '새로 만든 사진의 검수를 마치지 못했어요.',
  NEW_PHOTO_REQUIRED: '기존 사진과 같아 새 사진이 필요해요.',
  SCENE_TIMEOUT: '아직 결과가 도착하지 않았어요. 같은 요청으로 다시 확인해요.',
};

export type ShotIssue = {
  code: keyof typeof explanations;
  number: number;
  label: string;
  primary: number;
  failures:number;
  stored?:boolean;
};

export function isShotIssue(code: string): code is ShotIssue['code'] {
  return Object.hasOwn(explanations, code);
}

export function shotAction(issue: ShotIssue, count: number) {
  const n = issue.number;
  if (issue.code === 'SCENE_TIMEOUT') return n + '번 결과 확인 후 계속';
  if (n === count) return n + '번 다시 만들기';
  return n + (n === 1 ? '번부터 다시 만들기' : '번부터 이어 만들기');
}

// The server withholds rejected images. Show the actual primary input separately
// from the approved outputs, and keep their original shot numbers.
export function DetailShotNotice({issue, source, slots}: {
  issue: ShotIssue;
  source?: string;
  slots: {id: string; src?: string}[];
}) {
  const done = slots.filter(slot => slot.src).length;
  const explanation=!rejectedShot(issue.code) ? explanations[issue.code] :
    exhausted(issue.failures) ? (done ? '세 가지 구도가 검수를 통과하지 못했어요. 완성한 사진으로 계속할 수 있어요.' : '세 가지 구도가 검수를 통과하지 못했어요. 상품이 선명한 사진으로 바꿔 주세요.') :
    issue.failures===2 ? '다른 구도도 검수를 통과하지 못했어요. 마지막으로 배경을 단순하게 바꿀 수 있어요.' :
    '검수를 통과하지 못했어요. 다시 만들면 구도를 바꿔요.';
  return <div className="dcs-shot-notice" role="alert">
    <div className="dcs-shot-summary">
      <div>
        <strong><CircleAlert size={18} aria-hidden="true"/>
          <span>AI 화보 {issue.number}번{issue.label && ' · ' + issue.label}</span>
        </strong>
        <p>{explanation}</p>
      </div>
      {source && <figure>
        <img src={source} alt={`참고한 원본 사진 ${issue.primary}번`}/>
        <figcaption>원본 {issue.primary}번</figcaption>
      </figure>}
    </div>
    <div className="dcs-shot-count">
      <strong>{slots.length}장 중 {done}장 완성</strong>
      <span>남은 {slots.length - done}장</span>
    </div>
    {done > 0 && <div className="dcs-draft-photos" aria-label="완성한 화보" role="group">
      {slots.map((slot,i) => slot.src && <div key={slot.id}>
        <img src={slot.src} alt={`완성한 화보 ${i+1}번`}/>
        <span aria-hidden="true">{i+1}</span>
      </div>)}
    </div>}
    {done > 0 && <p className="dcs-kept">{issue.stored ? '완성한 사진은 이 기기의 내 프로젝트에 저장했어요.' :
      issue.stored===false ? '기기에 저장하지 못했어요. 화면을 닫기 전에 초안을 열어 저장해 주세요.' :
      '완성한 사진은 그대로 사용해요.'}</p>}
  </div>;
}
