import {ContactLineImageAdapter} from './contact-line-edit.mjs';
import {OpenAIImageAdapter,ProviderFailure,completeAdRequest} from './openai-image-adapter.mjs';
import {isCampaignPhoto,reviewedPhoto} from './detail-photo-review.mjs';

export function isDetailShot(request) {
  return isCampaignPhoto(request) && !completeAdRequest(request);
}

// Use the standard cloud adapter for every other workflow, including dimensions,
// precise edits, carousel and motion. Only the detail shoot has a review pass.
export class DetailCampaignAdapter extends ContactLineImageAdapter {
  async generateResponse(options) {
    if(!options.source || !isDetailShot(options.request)) return super.generateResponse(options);
    return reviewedPhoto(this,options,ProviderFailure);
  }
  async drawDetail({detailPrompt,...input}) {
    // One transport per draw, never replace the shared adapter's fetchImpl.
    // The base provider keeps its photo selection, timeout and usage accounting.
    const drawer=new OpenAIImageAdapter({
      apiKey:this.apiKey,timeoutMs:this.timeoutMs,
      fetchImpl:(url,init)=>{
        if(!url.endsWith('/images/edits') || !(init.body instanceof FormData) || !init.body.has('prompt'))
          throw new Error('Unexpected detail photo transport');
        init.body.set('prompt',detailPrompt);
        return this.fetchImpl(url,init);
      },
    });
    return drawer.generateResponse(input);
  }
}

// Advertise only from a server actually running this adapter. Keep the existing
// version body and status API compatible with installed clients.
export function advertiseDetailCampaign(server,adapter) {
  if(!(adapter instanceof DetailCampaignAdapter))return;
  server.prependListener('request',(req,res)=>{
    if(req.method!=='GET' || req.url.split('?')[0]!=='/api/version')return;
    res.setHeader('X-Aiadcast-Detail-Campaign','3');
    res.setHeader('Access-Control-Expose-Headers','X-Aiadcast-Detail-Campaign');
  });
}
