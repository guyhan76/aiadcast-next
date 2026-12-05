import {restorationRequest} from './product-restoration-review.mjs';

const upgradeKey = 'precision-restoration-original-items-cta-v1';

// Completed full-scene edits can serve a different request ID. Retire the
// earlier review contract while preserving the artifact, receipt and fingerprint.
export async function retireLegacyRestorationReviews(db) {
 const marker = db.prepare('SELECT value FROM local_development_meta WHERE key=?');
 if (await marker.get(upgradeKey)) return;
 const migrate = async () => {
  if (await marker.get(upgradeKey)) return;
  const page = db.prepare(`SELECT j.id,j.model_revision,g.request_json FROM jobs j
   JOIN generation_records g ON g.id=j.id WHERE j.id>? AND j.status IN ('ready','accepted')
   AND (j.model_revision LIKE '%/whole-scene-v3-product' OR j.model_revision LIKE '%/whole-scene-v2-camera')
   ORDER BY j.id LIMIT 64`);
  const retire = db.prepare("UPDATE jobs SET model_revision=? WHERE id=? AND model_revision=? AND status IN ('ready','accepted')");
  let after = '';
  while (true) {
   const rows = await page.all(after);
   for (const row of rows) {
    const request = JSON.parse(row.request_json);
    if ((request.subjectType === 'physical-product' || request.selectiveEdit?.sourceJobId?.startsWith('upload-')) &&
        restorationRequest(request.selectiveEdit?.prompt)) {
     await retire.run(row.model_revision + '/prior-restoration-review',row.id,row.model_revision);
    }
   }
   if (rows.length < 64) break;
   after = rows.at(-1).id;
  }
  await db.prepare('INSERT INTO local_development_meta (key,value) VALUES (?,?)').run(upgradeKey,'1');
 };
 if (typeof db.transaction === 'function') return db.transaction(migrate);
 // The local SQLite service invokes this before accepting HTTP traffic.
 db.exec('BEGIN IMMEDIATE');
 try { await migrate(); db.exec('COMMIT'); }
 catch (error) { db.exec('ROLLBACK'); throw error; }
}
