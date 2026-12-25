import {useEffect, useRef, useState} from 'react';
import {ChevronRight, Cloud, FileImage, Search, Trash2} from 'lucide-react';
import {DetailCardStudio} from './DetailCardStudio';
import {DetailStudio} from './DetailStudio';
import {deleteProject, listProjects, type StudioProject} from './detail-studio/client';
import {storageNamespace} from './beta-session';
import {offlineDemo} from './demo-mode';
import {draftPattern} from './detail-page/interrupted-campaign';
import {accountPages, type AccountPage} from './detail-page/account-pages';
import {listPages, removePage, type DetailSummary} from './detail-page/store';
import {ServerResults} from './ServerResults';
import {forgetServerResult} from './server-results';
import {useUiLanguage} from './ui-language';
import {detailHistoryHash} from './release-channel';
import './detail-project-history.css';

const batch = 10;
type Row = Pick<DetailSummary, 'id'|'updatedAt'|'name'> & {expiresAt?: string; count?: number; requested?: number;
  /** AI 완성형 상세페이지(이 기기 보관) */
  studio?: {project: StudioProject; thumb?: string; done: number; total: number; motions: number}};

const studioRow = (p: StudioProject): Row => ({id: p.id, updatedAt: p.updatedAt,
  name: p.plan ? (p.plan.brand && !p.plan.productName.includes(p.plan.brand) ? p.plan.brand + ' ' : '') + p.plan.productName : p.input.productName || '새 상세페이지',
  studio: {project: p, thumb: p.shots.find(s => s.image)?.image, done: p.shots.filter(s => s.state === 'done').length,
    total: p.plan?.sections.length ?? p.input.sections, motions: p.shots.filter(s => s.motion).length}});

export function DetailProjectHistory({savedId}: {savedId: string | null}) {
  const {language, t} = useUiLanguage();
  const [scope] = useState(storageNamespace);
  const [pages, setPages] = useState<DetailSummary[]>();
  const [studio, setStudio] = useState<StudioProject[]>([]);
  const [remote, setRemote] = useState<AccountPage[]>();
  const [deleteFailed, setDeleteFailed] = useState(false);
  const [failed, setFailed] = useState(false);
  const [remoteFailed, setRemoteFailed] = useState(false);
  const [attempt, retry] = useState(0);
  const [search, setSearch] = useState('');
  const [limit, setLimit] = useState(batch);
  const opened = useRef<string | null>(null);

  useEffect(() => {
    if (savedId) return;
    let read = 0;
    let controller: AbortController | undefined;
    const refresh = () => {
      if (document.hidden || storageNamespace() !== scope) return;
      const current = ++read;
      const valid = () => current === read && scope === storageNamespace();
      controller?.abort();
      controller = new AbortController();
      if (scope === 'guest' || offlineDemo()) setRemote([]);
      else {
        const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(12000)]);
        void accountPages(scope, signal).then(rows => {
          if (!valid()) return;
          setRemote(rows);
          setRemoteFailed(false);
        }).catch(() => {
          if (!valid()) return;
          setRemote([]);
          setRemoteFailed(true);
        });
      }
      void listProjects(scope).then(rows => { if (valid()) setStudio(rows); }).catch(() => undefined);
      void listPages(scope).then(rows => {
        if (!valid()) return;
        setPages(rows);
        setFailed(false);
      }).catch(() => { if (valid()) { setFailed(true); setPages([]); } });
    };
    refresh();
    document.addEventListener('visibilitychange', refresh);
    window.addEventListener('aiadcast-detail-saved', refresh);
    return () => {
      read++;
      controller?.abort();
      document.removeEventListener('visibilitychange', refresh);
      window.removeEventListener('aiadcast-detail-saved', refresh);
    };
  }, [scope, savedId, attempt]);

  async function remove(id:string) {
    if (storageNamespace()!==scope || !confirm(t('이 기기의 편집본을 지울까요? 서버 보관본은 만료 전까지 남아요.','Delete this local edit? The server copy remains until it expires.'))) return;
    try {
      await removePage(scope,id);
      if (storageNamespace()!==scope) return;
      setDeleteFailed(false);
      setPages(rows=>rows?.filter(r=>r.id!==id));
      retry(n=>n+1);
    } catch { setDeleteFailed(true); }
  }

  async function removeStudio(p: StudioProject) {
    if (storageNamespace()!==scope || !confirm(t('이 상세페이지를 지울까요? 지우면 되돌릴 수 없어요.','Delete this detail page? This cannot be undone.'))) return;
    try { await deleteProject(p); void forgetServerResult(p.id); setStudio(rows => rows.filter(r => r.id !== p.id)); setDeleteFailed(false); }
    catch { setDeleteFailed(true); }
  }

  if (savedId?.startsWith('studio-')) {
    return <DetailStudio key={savedId} openId={savedId} onBack={() => {
      if (opened.current === savedId) history.back();
      else location.hash = detailHistoryHash;
    }}/>;
  }
  if (savedId) {
    return <DetailCardStudio key={savedId} savedId={savedId} onBackToProjects={() => {
      if (opened.current === savedId) history.back();
      else location.hash = detailHistoryHash;
    }}/>;
  }

  // Same title can describe several distinct generations. Key by request,
  // always keeping a saved local revision ahead of its server copy.
  const merged = new Map<string,Row>();
  for (const row of remote ?? []) merged.set(row.id, row);
  for (const row of pages ?? []) merged.set(row.id, row);
  for (const p of studio) merged.set(p.id, studioRow(p));
  const words = search.toLocaleLowerCase().trim().split(/\s+/);
  const matches = [...merged.values()].filter(p => words.every(w => p.name.toLocaleLowerCase().includes(w)))
    .sort((a,b) => b.updatedAt.localeCompare(a.updatedAt));
  const time = new Intl.DateTimeFormat(language === 'ko' ? 'ko-KR' : 'en-US', {
    year:'numeric', month:'short', day:'numeric', hour:'2-digit', minute:'2-digit', second:'2-digit', hour12:false,
  });
  return <section className="detail-history" aria-labelledby="detail-history-title">
    <div className="detail-history-heading">
      <h2 id="detail-history-title">{t('최근 만든 상세페이지','Recent detail pages')}</h2>
      <a href="#detail-page">{t('새로 만들기','Create new')}</a>
    </div>
    <p>{t('서버 완성본을 열면 이 기기에 저장돼요.','Open a server copy to save it on this device.')}</p>
    {deleteFailed && <p role="alert">{t('기기에서 지우지 못했어요.','Could not delete the local copy.')}</p>}
    {(failed || remoteFailed) && <div role="alert">
      {failed && t('기기 목록을 불러오지 못했어요. ','Could not load local pages. ')}
      {remoteFailed && t('서버 목록을 불러오지 못했어요.','Could not load server copies.')}
      <button type="button" onClick={() => retry(n => n+1)}>{t('다시 확인','Retry')}</button></div>}
    {(!pages || !remote) && <p role="status">{t('불러오는 중…','Loading…')}</p>}
    {!pages || !merged.size ? (pages && remote && !failed && !remoteFailed &&
      <div className="project-empty"><FileImage aria-hidden="true"/><h2>{t('저장한 상세페이지가 없습니다.','No saved detail pages yet.')}</h2></div>)
      : <>
        <label className="project-search"><Search size={19} aria-hidden="true"/>
          <input type="search" aria-label={t('상세페이지 검색','Search detail pages')} placeholder={t('상품명 검색','Search by product name')}
            value={search} onChange={e => {setSearch(e.target.value); setLimit(batch);}}/>
        </label>
        {remote && !matches.length && <p role="status">{t('검색 결과가 없습니다.','No matches.')}</p>}
        <ul>{matches.slice(0, limit).map(row => <li key={row.id}>
          <button type="button" className="detail-history-open" onClick={() => {
            opened.current = row.id;
            location.hash = detailHistoryHash + '&open=' + encodeURIComponent(row.id);
          }}>
            <span className="detail-history-icon">{row.studio?.thumb ? <img src={row.studio.thumb} alt=""/> : row.expiresAt ? <Cloud size={23} aria-hidden="true"/> : <FileImage size={23} aria-hidden="true"/>}</span>
            <span><strong>{row.name}</strong><time dateTime={row.updatedAt}>{time.format(new Date(row.updatedAt))}</time>
              {row.studio && <small>{t(`${row.studio.done}/${row.studio.total} 섹션`, `${row.studio.done}/${row.studio.total} sections`)}{row.studio.motions ? t(` · 모션 ${row.studio.motions}개`, ` · ${row.studio.motions} motion`) : ''}{row.studio.done < row.studio.total ? t(' · 이어서 만들기', ' · Continue') : ''}</small>}
              {draftPattern.test(row.id) && <small>{row.count ? t(row.requested+'장 중 '+row.count+'장 · 초안 열기 · 추가 차감 없음','Draft · '+row.count+' of '+row.requested+' photos · No charge') : t('편집용 초안','Editable draft')}</small>}
              {row.expiresAt && <small>{row.count ? t('사진 보관 · ','Photos until ') : t('서버 완성본 · ','Server copy until ')}{new Date(row.expiresAt).toLocaleString(language==='ko'?'ko-KR':'en-US',
                {month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit',hour12:false})}{t('까지','')}</small>}</span>
            <ChevronRight size={19} aria-hidden="true"/>
          </button>
          {!row.expiresAt && <button type="button" className="detail-history-delete" aria-label={t(row.name+' 기기에서 지우기','Delete '+row.name+' from device')} onClick={()=>void (row.studio ? removeStudio(row.studio.project) : remove(row.id))}><Trash2 size={17} aria-hidden="true"/></button>}
        </li>)}</ul>
        {limit < matches.length && <button type="button" className="library-more" onClick={() => setLimit(n => n+batch)}>
          {t('상세페이지 더 보기','Show more detail pages')}
        </button>}
      </>}
    {pages && <ServerResults kind="detail" onDevice={studio.map(p => p.id)}/>}
  </section>;
}
