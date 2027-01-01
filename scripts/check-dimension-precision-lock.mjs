// DO NOT regenerate these hashes to make a failing build pass.
// Owner-approved functional baseline: 2026-11-30, 13:40 KST.
// Git blob IDs are pinned to the exact verified live source revision.
// Owner-approved Veo video channel update changes only the two generation service entries.
// Owner-approved 2026-12-11 (CEO): detail-page AI plan route + 5-credit reserve/capture/refund only;
// updates beta-server, generation-service and their generated cloud variants (cloud/beta, generation-base, http-base).
// Owner-approved 2026-12-13 (CEO decision card): detail-page ad-claim check only (consent error code, check result on
// the uncharged failed plan row); updates generation-service and its generated cloud variant generation-base.
// Owner-approved 2026-12-18 (CEO, project chat): detail-page reservation only — log the real failure reason and retry the
// atomic reservation once on a non-API error; prices and capture/refund unchanged. Updates generation-service and generation-base.
// Owner-approved 2026-12-24 (CEO decision card, PR 305): sales readiness only — member limit setting, Kakao members counted
// as customers and one-time sales backfill; dimension and precision code unchanged. Updates cloud/beta only.
// Owner-approved 2026-12-25 (CEO decision card): one route that hands /api/results to the finished-ad keeper only;
// dimension and precision code unchanged. Updates beta-server and its generated cloud variant http-base.
// Owner-approved 2026-12-25 (CEO decision card, PR 317): text and vision model gpt-6.2-sol only — model name, prices, cost
// holds, reasoning-token allowance, unsupported `n` removed, evenly spread outline points. Updates the six files listed in
// docs/DIMENSION-PRECISION-PROTECTION.md after live edit, dimension and landmark runs.
// Owner-approved 2026-12-26 (CEO decision card): basic text cost hold $0.08 -> $0.12 only. Updates text-assistant.
// Owner-approved 2026-12-26 (CEO decision card): dimension arrows calculated in code on a clean ad, and prices the customer
// did not supply held back. Updates the five files listed in docs/DIMENSION-PRECISION-PROTECTION.md after live ad runs.
// Owner-approved 2026-12-26 (CEO decision card, PR 330): a box fold line reported for a hidden lower edge becomes that lower
// edge. Updates dimension-landmark-assistant only.
// Owner-approved 2026-12-26 (CEO decision card): orders past the two made at once wait in line (10 people, 3 minutes)
// instead of failing. Updates beta-server and its generated http-base only.
// Owner-approved 2026-12-30 (CEO decision card): one-time 5-credit sign-up gift for new verified members only; dimension and
// precision code unchanged. Updates cloud/beta only.
// Owner-approved 2026-12-31 (CEO decision card, PR 342): request and login limits counted per visitor under a shared
// ceiling. Updates beta-server, its generated http-base and one import path in build-cloud-variants only.
// Owner-approved 2027-01-01 (CEO decision card, PR 343): credits of a lost, closed-app or restart-interrupted video or plan
// come back promptly. Updates generation-service, its generated generation-base and two method names in build-cloud-variants only.
import {createHash} from 'node:crypto';
import {readFileSync,lstatSync,realpathSync} from 'node:fs';
import {resolve,relative,isAbsolute} from 'node:path';
import {fileURLToPath} from 'node:url';

export const approvedCommit='0cf429ad00c97d7c0234934273ab0e048cc9f0ed';
export const approvedFiles=Object.freeze({
  "scripts/build-cloud-variants.mjs": "9072e1ca6e43af0e5348073c2b74b9e3803adf5a",
  "server/automatic-image-skills.mjs": "2bd75a296a43c5f0735188ed84a9d352ae541b00",
  "server/beta-server.mjs": "e68b21ed6a6c60795cd79f401d220c2b8b1b4a77",
  "server/cloud/beta.mjs": "4039c69663b551c7f966d440e5341f6880fa060a",
  "server/cloud/generation-base.mjs": "e223bf9f72b2f1fa52524cfd391f8fb977fd350c",
  "server/cloud/http-base.mjs": "94fb20213d6089de66699053c36961b8498be544",
  "server/coordinate-dimension-generation.mjs": "07188c03878957bfa5a74ce1fa6e00104b616909",
  "server/dimension-axis-audit.mjs": "dfd12367d99d92c919d9ff48e4ab538a40626ba4",
  "server/dimension-geometry-guidance.mjs": "eb8e77b0b08c82ce041345ff6b5c36a89acf4df2",
  "server/dimension-label-repair.mjs": "fe4b6c4228521cf4cb44ab5706fd525361c0f118",
  "server/dimension-landmark-assistant.mjs": "3fa6a5d8892398e00cc4927ab3335168c132a17d",
  "server/dimension-reference-guide.mjs": "8d5aab7767db6917c1ce2752a850c1ca225a2bc4",
  "server/dimension-vector-overlay.mjs": "24a6d6bba3c06a261d16c060e75455907a4e8dbc",
  "server/edit-vision.mjs": "7e2c2d1065ab1bd9ce3b42ce598ed394d1da6bae",
  "server/generation-service.mjs": "35fb160ee58711d3a2d5518b8e3e92892a988d3b",
  "server/locate-edit-region.mjs": "bf6c7cd9a81f5b3a32b3013c2a56cc90f95dba25",
  "server/openai-image-adapter.mjs": "ca6311d9c051c9bd02bbe0729108f28110edd3d2",
  "server/selective-image-edit.mjs": "dd16d9cd892e3862cda10ed3f0d0b753ffa9dde1",
  "server/text-assistant.mjs": "503861ca1b924a18e06877b03cc810ce5462a72c",
  "src/BatchResults.tsx": "b4351b8de656a6b399e4388714911bd2c4605156",
  "src/CreateCampaign.tsx": "9b183ad6497850530bb81fa2ad1cd1d95f45d1c5",
  "src/DimensionDisplayChoice.tsx": "bf401adb198dd590d79133111517ed0caf7e1b10",
  "src/DimensionInputs.tsx": "ad722a9393121c4c248de3d767a1468b8958b6ba",
  "src/GenerationPanel.tsx": "1d81f03981cd8a59cce9e8594e03832cfcd351cd",
  "src/ManualDimensionPanel.tsx": "e220cba85f81e8769bbaf646c5abda946e535882",
  "src/PrecisionEditAction.tsx": "ab904f0628c53de9dfad41dfe2718dd131e2bdd9",
  "src/SelectiveComparison.tsx": "ed78a788fd62dad976bd759726800300885a87fc",
  "src/SelectiveImageEditor.tsx": "b8245433bbd02ec602047ca8e82664a09db4f145",
  "src/SimpleAdResult.tsx": "b6755f8ada3c11ce5f9d755b03bc274280897bb7",
  "src/ad-batch.css": "ac4286579ebf257f444884e50a9792658f59f775",
  "src/ai-dimension-display.ts": "0e63278d87b3c804a8e4b5efc1d0fe9f398e6e2d",
  "src/automatic-dimension-placement.ts": "90c6e44d071fc683b18956bc93d57cf78895e2a7",
  "src/batch-export.ts": "ed8bfeb00abb12a04e35ce811c23ec6b3a997254",
  "src/complete-ad.ts": "f47c32ebe4ced30b252dfb01f551528dfae6542f",
  "src/consumer-campaign.ts": "9fc38727461e0aec0a90f56570c4a15b5bf24f76",
  "src/coordinate-dimension-plan.ts": "e42db15450907ce8143f69849fe7a5a9045a1b94",
  "src/dimension-annotation.ts": "786fd7aa505ec10d01c01695eca8df1f1f436bfa",
  "src/dimension-axis-binding.d.mts": "f4968c183dc05a8378b9759110dfc6e24c272acf",
  "src/dimension-axis-binding.mjs": "7999348c71ea0c62c0c998a72c8397c029a3baa9",
  "src/dimension-landmarks.d.mts": "ff473b7938a8a8128e45d2faee6b96da7709c416",
  "src/dimension-landmarks.mjs": "870401c368dc9c250f128a46f941eba9791afed0",
  "src/dimension-units.ts": "a3ba70cfe8a4d7e57ce26d0ce5fccb5ba791b01a",
  "src/dimension-vector-prompt.ts": "22a533cf14cd81602bef623fded5cd3dbec02afc",
  "src/dimension-vector-request.d.mts": "8a7558ffcf43193dd3e8f4b083c6cbae90aee959",
  "src/dimension-vector-request.mjs": "315a1edcb3b4216611cae65969b808b770e6c642",
  "src/edit-camera.ts": "19ffd916b7c5ddf62548b7cb27b8e7da4d96289d",
  "src/formats.ts": "516a3d3f375d5323eee34bddf96f56c59ced5125",
  "src/generated.ts": "9055d714cd7a473d0fdd75d1b9b98440bd40a42b",
  "src/generation-client.ts": "78c353f5be21b64315afe62622734ae49a1d2fa3",
  "src/generation-input.ts": "2471c836dff4a6114d7512df6faef78eca5d5b85",
  "src/generation-match.ts": "c194bad07cb4ded2ef25a8c94c63eb9670f564aa",
  "src/generation.ts": "de5ad1654f01fe57e2ecfaaa8003acd029618034",
  "src/image-media.ts": "85bc451ab095df3d31a391022f69aadfa12b32f3",
  "src/manual-dimension-render.ts": "3eecdbcd743e587ca3cd40b47cc237b3f2983a4e",
  "src/manual-dimensions.ts": "854ecb7f94b88997fd9f29b44c5eb76e44074b93",
  "src/model.ts": "2a713fccd3064efc1db728e7f18605f747f3ee5a",
  "src/photo-roles.ts": "6898658c4c1338ac1cf4f5fd5e6350d89601b15d",
  "src/precision-edit-file.ts": "d161758ee018b6755e941c4cb5906427f1728db2",
  "src/product.ts": "4466681dc02ee224a8fb22efe40f49f16f4e682c",
  "src/reference-dimension-recovery.ts": "5362fa919e08f1fee6f39b0e40c2d84ccca7f30c",
  "src/reference-span-registration.d.mts": "657ef8a6c0beb7179e39ef1a1d41e05b3e94978c",
  "src/reference-span-registration.mjs": "f01e8d908bb719e49af9b97131a65166cc5df584",
  "src/render.ts": "af2add7472d40c63fc92cf493e996f0368eabfb7",
  "src/selective-image-editor.css": "e6f16225e6a22998a438f077032c6aa9e4664c5c",
  "src/selective-preservation.ts": "6d002a071521510857e6512ae855c8029ddff3d2",
  "src/storage.ts": "f2fc10c22e1048e34fc23e323083add416996a6d",
  "src/submit-ad-batch.ts": "5ba5a6b05324405628536d32cc8168ed7b9634c8",
  "tests-domain/ai-dimension-display.test.mjs": "ea519c3120c24a72d4e13f4c3d8070b263dc3da5",
  "tests-domain/coordinate-dimension-generation.test.mjs": "a5e7a7bcb2c35235896801c788852dd06ad38916",
  "tests-domain/dimension-axis-binding.test.mjs": "ddc21aaeee7e0665aeb3b28c3fcb76e60de05753",
  "tests-domain/dimension-landmarks.test.mjs": "901823f5994ae0fd33ccd1fc38ba8ac63e6f7c91",
  "tests-domain/manual-dimensions.test.mjs": "191f37f9810c15dc9d8091a9df4568ed3f936f8f",
  "tests/creation-home.spec.ts": "317c6c72f49cc2f327c6b0989f686a472cfbf316"
});

export function gitBlobId(bytes){
 return createHash('sha1').update('blob '+bytes.length+'\0').update(bytes).digest('hex');
}
export function verifyProtectedFiles(root,expected=approvedFiles){
 const base=realpathSync(root),failures=[];
 for(const [path,hash] of Object.entries(expected)){
  try{
   const file=resolve(base,path),rel=relative(base,file);
   if(!rel||rel.startsWith('..')||isAbsolute(rel)||!lstatSync(file).isFile()||realpathSync(file)!==file)throw Error('not a regular in-repository file');
   const actual=gitBlobId(readFileSync(file));
   if(actual!==hash)failures.push({path,reason:'content changed',expected:hash,actual});
  }catch(error){failures.push({path,reason:error.message});}
 }
 return failures;
}
export function verifyLock(root){
 const failures=verifyProtectedFiles(root);
 if(failures.length){
  console.error('DIMENSION/PRECISION LOCK FAILED. Stop the release. Do not refresh hashes without explicit owner approval.');
  for(const failure of failures)console.error(JSON.stringify(failure));
  return false;
 }
 console.log('DIMENSION/PRECISION LOCK OK: '+Object.keys(approvedFiles).length+' files match '+approvedCommit);
 return true;
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 process.exitCode=verifyLock(process.argv[2]??process.cwd())?0:1;
}
