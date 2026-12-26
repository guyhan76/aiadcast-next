import {createServer} from 'node:http';
import {DetailCampaignAdapter,advertiseDetailCampaign} from '../detail-campaign-adapter.mjs';
import {createCloudBackend} from './beta.mjs';
import {answerStandby} from './standby-page.mjs';
import {geminiFeedConnection} from '../gemini-omni-video.mjs';
const listen=(server,port)=>new Promise((resolve,reject)=>{server.once('error',reject);server.listen(port,'0.0.0.0',()=>{server.removeListener('error',reject);resolve();});});
const close=server=>new Promise(resolve=>server.close(resolve));
export async function startCloudServer(config,env=process.env,options={}){
 let standby;
 try{
  const adapter=options.adapter??(config.key?new DetailCampaignAdapter({apiKey:config.key,enableEdits:config.enabled}):undefined);
  const app=await createCloudBackend(config,env,{...options,adapter,onStandby:async()=>{
   // Render switches traffic only after the new instance is healthy. A passive
   // instance lets that handover finish, without recovering or dispatching work
   // while the old instance still holds its PostgreSQL session lock.
   standby=createServer(answerStandby);standby.requestTimeout=10000;standby.headersTimeout=5000;standby.maxConnections=100;
   await listen(standby,config.port);
  }});
  advertiseDetailCampaign(app.server,adapter);
  if(standby){await close(standby);standby=null;}
  try{await listen(app.server,config.port);}catch(e){await app.close();throw e;}
  void geminiFeedConnection().then(result=>console.info('Gemini one-page connection:',JSON.stringify(result)));
  return app;
 }catch(e){if(standby)await close(standby);throw e;}
}
