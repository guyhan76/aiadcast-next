import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,writeFileSync,unlinkSync,symlinkSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {approvedCommit,approvedFiles,gitBlobId,verifyProtectedFiles} from './check-dimension-precision-lock.mjs';

test('approved baseline identifies protected production and regression paths',()=>{
 assert.equal(approvedCommit,'0cf429ad00c97d7c0234934273ab0e048cc9f0ed');
 assert.equal(Object.keys(approvedFiles).length,73);
 for(const p of ['src/ai-dimension-display.ts','src/SelectiveImageEditor.tsx','server/openai-image-adapter.mjs','server/selective-image-edit.mjs','server/cloud/generation-base.mjs','tests-domain/ai-dimension-display.test.mjs'])assert.match(approvedFiles[p],/^[a-f0-9]{40}$/);
 assert.equal(gitBlobId(Buffer.from('hello\n')),'ce013625030ba8dba906f756967f9e9ca394464a');
});
test('integrity guard accepts exact contents, refuses modified, missing and symlinked files',t=>{
 const root=mkdtempSync(join(tmpdir(),'dimension-lock-'));t.after(()=>rmSync(root,{recursive:true,force:true}));
 const path=join(root,'protected.ts'),original=Buffer.from('export const approved=true;\n'),expected={'protected.ts':gitBlobId(original)};
 writeFileSync(path,original);
 assert.deepEqual(verifyProtectedFiles(root,expected),[]);
 writeFileSync(path,'export const approved=false;\n');
 assert.equal(verifyProtectedFiles(root,expected)[0].reason,'content changed');
 unlinkSync(path);assert.equal(verifyProtectedFiles(root,expected).length,1);
 writeFileSync(join(root,'replacement.ts'),original);symlinkSync('replacement.ts',path);
 assert.equal(verifyProtectedFiles(root,expected).length,1);
});
