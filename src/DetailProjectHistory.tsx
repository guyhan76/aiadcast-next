import {useEffect, useRef, useState} from 'react';
import {ChevronRight, FileImage, Search} from 'lucide-react';
import {DetailCardStudio} from './DetailCardStudio';
import {storageNamespace} from './beta-session';
import {listPages, type DetailSummary} from './detail-page/store';
import {useUiLanguage} from './ui-language';
import {detailHistoryHash} from './release-channel';
import './detail-project-history.css';

const batch = 10;

export function DetailProjectHistory({savedId}: {savedId: string | null}) {
  const {language, t} = useUiLanguage();
  const [scope] = useState(storageNamespace);
  const [pages, setPages] = useState<DetailSummary[]>();
  const [failed, setFailed] = useState(false);
  const [attempt, retry] = useState(0);
  const [search, setSearch] = useState('');
  const [limit, setLimit] = useState(batch);
  const opened = useRef<string | null>(null);

  useEffect(() => {
    if (savedId) return;
    let read = 0;
    const refresh = () => {
      if (document.hidden || storageNamespace() !== scope) return;
      const current = ++read;
      void listPages(scope).then(rows => {
        if (current !== read || storageNamespace() !== scope) return;
        setPages(rows);
        setFailed(false);
      }).catch(() => { if (current === read) setFailed(true); });
    };
    refresh();
    document.addEventListener('visibilitychange', refresh);
    window.addEventListener('aiadcast-detail-saved', refresh);
    return () => {
      read++;
      document.removeEventListener('visibilitychange', refresh);
      window.removeEventListener('aiadcast-detail-saved', refresh);
    };
  }, [scope, savedId, attempt]);

  if (savedId) {
    return <DetailCardStudio key={savedId} savedId={savedId} onBackToProjects={() => {
      if (opened.current === savedId) history.back();
      else location.hash = detailHistoryHash;
    }}/>;
  }

  const query = search.trim().toLocaleLowerCase();
  const matches = pages?.filter(p => p.name.toLocaleLowerCase().includes(query)) ?? [];
  const time = new Intl.DateTimeFormat(language === 'ko' ? 'ko-KR' : 'en-US', {
    year:'numeric', month:'short', day:'numeric', hour:'2-digit', minute:'2-digit', second:'2-digit', hour12:false,
  });
  return <section className="detail-history" aria-labelledby="detail-history-title">
    <div className="detail-history-heading">
      <h2 id="detail-history-title">{t('최근 만든 상세페이지','Recent detail pages')}</h2>
      <a href="#detail-page">{t('새로 만들기','Create new')}</a>
    </div>
    <p>{t('이 기기에 저장된 최신 편집본을 열어요.','Open the latest edits saved on this device.')}</p>
    {failed ? <div role="alert">{t('목록을 불러오지 못했어요.','Could not load your pages.')}
      <button type="button" onClick={() => retry(n => n+1)}>{t('다시 확인','Retry')}</button></div>
      : !pages ? <p role="status">{t('불러오는 중…','Loading…')}</p>
      : !pages.length ? <div className="project-empty"><FileImage aria-hidden="true"/><h2>{t('저장한 상세페이지가 없습니다.','No saved detail pages yet.')}</h2></div>
      : <>
        <label className="project-search"><Search size={19} aria-hidden="true"/>
          <input type="search" aria-label={t('상세페이지 검색','Search detail pages')} placeholder={t('상품명 검색','Search by product name')}
            value={search} onChange={e => {setSearch(e.target.value); setLimit(batch);}}/>
        </label>
        {!matches.length && <p role="status">{t('검색 결과가 없습니다.','No matches.')}</p>}
        <ul>{matches.slice(0, limit).map(row => <li key={row.id}>
          <button type="button" onClick={() => {
            opened.current = row.id;
            location.hash = detailHistoryHash + '&open=' + encodeURIComponent(row.id);
          }}>
            <span className="detail-history-icon"><FileImage size={23} aria-hidden="true"/></span>
            <span><strong>{row.name}</strong><time dateTime={row.updatedAt}>{time.format(new Date(row.updatedAt))}</time></span>
            <ChevronRight size={19} aria-hidden="true"/>
          </button>
        </li>)}</ul>
        {limit < matches.length && <button type="button" className="library-more" onClick={() => setLimit(n => n+batch)}>
          {t('상세페이지 더 보기','Show more detail pages')}
        </button>}
      </>}
  </section>;
}
