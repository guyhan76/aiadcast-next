import {test} from 'node:test';
import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
import {verifyProtectedFiles} from '../scripts/check-dimension-precision-lock.mjs';

// Run the same immutable production check in App checks for main and PRs.
test('web deployment must match the approved dimension and precision sources',()=>{
  assert.deepEqual(verifyProtectedFiles(fileURLToPath(new URL('../',import.meta.url))),[]);
});
