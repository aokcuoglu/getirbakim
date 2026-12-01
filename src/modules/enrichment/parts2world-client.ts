import {PARTS2WORLD,articleInfoPattern,catalogPathPattern} from './parts2world-adapter';
import {connect as netConnect} from 'node:net';
import {localAddressFetch,openTunnel,proxiedFetch,type EgressProxy} from '../suppliers/egress-proxy';
export class SourceBlocked extends Error {}
/** The article answered HTTP 529 ("The website is not working properly"): a per-article failure, not a block (#1469). */
export class ArticleUnavailable extends Error {}
const UA='Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/154.0.0.0 Safari/537.36';
const sleep=(ms:number)=>new Promise(r=>setTimeout(r,ms));
/** Sequential, paced client for parts2world.com's public TecDoc API. The site answered HTTP 429 at about one request a
 *  second during the #382 measurement, so the default pace is slower and any block or rate-limit answer stops the run
 *  instead of being retried. Answers often take several seconds. */
export class Parts2WorldClient {
 private last=0;requests=0;
 /** Interval multiplier: the catalog crawl sets 2 beside a running collect worker on the same IP (#1512). Counted from the
  *  previous request's start like the interval itself, so the slowdown adds to the gap instead of overlapping it. */
 slowdown=1;
 /** Called after every catalog/article-info request with its duration and, for a failed attempt, the error (diagnosing slow leaves, #1507). */
 onRequest?:(info:{path:string;ms:number;error?:string})=>void;
 /** proxy: send every request through that CONNECT proxy (its own egress IP); localAddress: connect from that IP of this
  *  host (the VPS's second IPv4, #1547); neither = direct connection. */
 constructor(readonly intervalMs=2500,readonly jitterMs=1000,private readonly proxy?:EgressProxy,private readonly localAddress?:string,
  /** Retries after a failed attempt (30 s later); `probe` sets 0 so it makes exactly one request. */private readonly retries=1){}
 private get=(url:URL|string,init:RequestInit)=>this.proxy?proxiedFetch(this.proxy,url,init):this.localAddress?localAddressFetch(this.localAddress,url,init):fetch(url,init);
 /** Opens and closes one tunnel (proxy) or TCP connection (localAddress) to parts2world.com so a down tunnel, a host the
  *  proxy refuses or an address this host does not have fails the run at once. */
 async preflight(){
  const host=new URL(PARTS2WORLD).hostname;
  if(this.proxy){(await openTunnel(this.proxy,host,443)).destroy();return;}
  const localAddress=this.localAddress;
  if(!localAddress)return;
  await new Promise<void>((resolve,reject)=>{
   const socket=netConnect({host,port:443,localAddress,timeout:15000});
   socket.once('connect',()=>{socket.destroy();resolve();});
   socket.once('timeout',()=>{socket.destroy();reject(Error(`connect from ${localAddress} timed out`));});
   socket.once('error',reject);
  });
 }
 private async pace(){const wait=this.last+this.intervalMs*this.slowdown+Math.random()*this.jitterMs-Date.now();if(wait>0)await sleep(wait);this.last=Date.now();this.requests++;}
 /** One article-info answer; null for 404. */
 async articleInfo(path:string):Promise<unknown|null>{
  if(!articleInfoPattern.test(path))throw Error('Source path rejected: '+path);
  return this.json(path,90000);
 }
 /** One catalog answer (vehicle tree, spare groups, article list, #1507); null for 404. Same status rules as articleInfo. */
 async catalog(path:string):Promise<unknown|null>{
  if(!catalogPathPattern.test(path))throw Error('Source path rejected: '+path);
  // An article list of a leaf group can take minutes; the small tree answers do not.
  return this.json(path,path.includes('/articles/')?300000:120000);
 }
 private async json(path:string,timeoutMs:number):Promise<unknown|null>{
  for(let attempt=0;;attempt++){
   await this.pace();
   const startedAt=Date.now();
   try{
    const response=await this.get(PARTS2WORLD+path,{redirect:'error',signal:AbortSignal.timeout(timeoutMs),
     headers:{'User-Agent':UA,Accept:'application/json, text/plain, */*','Accept-Language':'en',Referer:PARTS2WORLD+'/tecdoc/'}});
    if([403,429,503].includes(response.status)){await response.body?.cancel();throw new SourceBlocked(`parts2world.com answered HTTP ${response.status} for ${path}`);}
    if(response.status===404){await response.body?.cancel();return null;}
    if(response.status===529){await response.body?.cancel();throw new ArticleUnavailable(`HTTP 529 for ${path}`);}
    if(!response.ok){await response.body?.cancel();throw Error(`HTTP ${response.status} for ${path}`);}
    const body=await response.json();
    this.onRequest?.({path,ms:Date.now()-startedAt});
    return body;
   }catch(error){
    this.onRequest?.({path,ms:Date.now()-startedAt,error:String(error).slice(0,200)});
    // A timeout is not retried: the same slow answer would cost another full timeout.
    if(error instanceof SourceBlocked||error instanceof ArticleUnavailable||(error as Error).name==='TimeoutError'||attempt>=this.retries)throw error;
    await sleep(30000);
   }
  }
 }
 /** Downloads a product photo from the site's image path; null when it answers something else. */
 async image(url:string):Promise<Buffer|null>{
  const parsed=new URL(url);
  if(parsed.origin!==PARTS2WORLD||!parsed.pathname.startsWith('/_debug/tecdoc-images/'))throw Error('Image URL rejected: '+url);
  await this.pace();
  const response=await this.get(parsed,{redirect:'error',signal:AbortSignal.timeout(60000),headers:{'User-Agent':UA,Referer:PARTS2WORLD+'/tecdoc/',Accept:'image/avif,image/webp,image/png,image/jpeg,*/*;q=0.5'}});
  if([403,429,503].includes(response.status)){await response.body?.cancel();throw new SourceBlocked(`parts2world.com answered HTTP ${response.status} for an image`);}
  const type=response.headers.get('content-type')||'',length=Number(response.headers.get('content-length')||0);
  if(!response.ok||!type.startsWith('image/')||length>10*1024*1024){await response.body?.cancel();return null;}
  const bytes=Buffer.from(await response.arrayBuffer());
  return bytes.length&&bytes.length<=10*1024*1024?bytes:null;
 }
}
