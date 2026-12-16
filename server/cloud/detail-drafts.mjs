import {cloudSchema} from './postgres.mjs';

// Legacy tabs have no local receipt until copywriting starts. Reconstruct
// only a proven prefix of ONE checked campaign, never a time-only grouping.
// No image bodies, supplier requests, writes or new delivery entitlements.
export async function detailDrafts(db, owner) {
  const schema = '"'+cloudSchema(owner)+'".';
  const now = Date.now();
  const rows = await db.prepare(`WITH plans AS (
    SELECT request_id, created_at, error_code, lead(created_at) OVER (ORDER BY created_at,id) AS next_at
    FROM ${schema}detail_page_plans WHERE created_at > ?
  ), interrupted AS (
    SELECT p.* FROM plans p WHERE p.error_code='AD_CHECK_DONE'
      AND p.request_id ~ '^dc[0-9a-f]{32}$' AND EXISTS (
        SELECT 1 FROM ${schema}generation_records f WHERE f.created_at>p.created_at
          AND (p.next_at IS NULL OR f.created_at<p.next_at) AND f.error_code IN ('PROVIDER_QUOTA_EXHAUSTED','PROVIDER_BALANCE_EXHAUSTED','DETAIL_SHOT_REJECTED','DETAIL_REVIEW_FAILED','NEW_PHOTO_REQUIRED')
      )
  )
  SELECT p.request_id, d.result_json::json #> '{check,reference,direction}' AS direction,
    g.id, g.source_hash, g.created_at, g.request_json::json->>'productName' AS product,
    g.request_json::json->>'brief' AS brief, g.artifact_hash, g.artifact_role,
    g.error_code, j.status, j.expires_at
  FROM interrupted p JOIN ${schema}detail_page_plans d ON d.request_id=p.request_id
  JOIN ${schema}generation_records g ON g.created_at>p.created_at AND (p.next_at IS NULL OR g.created_at<p.next_at)
  JOIN ${schema}jobs j ON j.id=g.id
  WHERE EXISTS (SELECT 1 FROM ${schema}generation_keys k WHERE k.job_id=g.id AND k.request_id ~ '^dps[0-9a-f]{32}$')
  ORDER BY p.created_at DESC, g.created_at, g.id`).all(now-26*3600000);
  const groups = new Map();
  for (const row of rows) {
    if (!groups.has(row.request_id)) groups.set(row.request_id, []);
    groups.get(row.request_id).push(row);
  }
  const reviewFailure = row => ['DETAIL_SHOT_REJECTED','DETAIL_REVIEW_FAILED','NEW_PHOTO_REQUIRED'].includes(row.error_code);
  const released = row => row.status==='released' && (reviewFailure(row) ||
    ['PROVIDER_QUOTA_EXHAUSTED','PROVIDER_BALANCE_EXHAUSTED'].includes(row.error_code));
  const drafts = [];
  for (const [key, group] of groups) {
    const last = group.at(-1), d = last.direction;
    if (!d?.item || !d.subject || !Array.isArray(d.shots) || d.shots[0]?.role!=='cover' ||
        !released(last)) continue;
    const images = [];
    for (const row of group) {
      const shot = d.shots[images.length];
      if (!shot?.label || !shot.scene || row.product!==d.subject.trim().slice(0,80) ||
          !row.brief?.startsWith('상세페이지 화보 v3 · ') ||
          !row.brief.includes(shot.role+' · '+shot.label+' / '+shot.scene)) { images.length=0; break; }
      if (released(row)) continue;
      if (row.status!=='accepted' || row.error_code || row.expires_at<=now || !row.artifact_hash ||
          row.artifact_role!=='creative' || images.some(im=>im.hash===row.artifact_hash)) { images.length=0; break; }
      images.push({id:row.id,hash:row.artifact_hash,expiresAt:row.expires_at});
    }
    if (!images.length || images.length>=d.shots.length || d.shots.length>10) continue;
    const summary = {id:'dd'+key.slice(2), name:d.item, count:images.length, requested:d.shots.length,
      ...(reviewFailure(last)?{resumeCount:d.shots.length}:{}), updatedAt:new Date(last.created_at).toISOString(),
      expiresAt:new Date(Math.min(...images.map(i=>i.expiresAt))).toISOString()};
    const sources = [...new Set(group.filter(r=>r.expires_at>now && r.source_hash).map(r=>r.source_hash))];
    const sourceSlots=group.filter(r=>r.status==='accepted').map(r=>sources.indexOf(r.source_hash));
    drafts.push({summary, images, sources, sourceSlots, direction:{...d, shots:d.shots.slice(0,images.length)}});

  }
  return drafts;
}
