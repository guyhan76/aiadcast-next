import {execFile} from 'node:child_process';

export async function readWords(bytes){
  const tsv=await new Promise((resolve,reject)=>{
    const child=execFile('tesseract',['stdin','stdout','-l','kor+eng','--psm','11','tsv'],{timeout:30000,maxBuffer:2*1024*1024,env:{...process.env,OMP_THREAD_LIMIT:'1'}},
      (error,stdout)=>error?reject(error):resolve(stdout));
    child.stdin.on('error',reject);
    child.stdin.end(bytes);
  });
  return tsv.split(/\r?\n/).slice(1).map(row=>row.split('\t')).filter(cell=>cell[0]==='5'&&cell[11]?.trim())
    .map(cell=>({x:Number(cell[6]),y:Number(cell[7]),w:Number(cell[8]),h:Number(cell[9]),text:cell[11]}));
}
