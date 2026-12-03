import {PARTS2WORLD,articleInfoPattern,catalogPathPattern} from './parts2world-adapter';
import {connect as netConnect} from 'node:net';
import {localAddressFetch,openTunnel,proxiedFetch,type EgressProxy} from '../suppliers/egress-proxy';
export class SourceBlocked extends Error {}
/** The article answered HTTP 529 ("The website is not working properly"): a per-article failure, not a block (#1469). */
export class ArticleUnavailable extends Error {}
/** No connection to parts2world.com could be made at all (#1696): its certificate was rejected (2026-12-02 it served a
 *  self-signed one), the name did not resolve, or the host refused / could not be reached. The request never reached the
 *  site, so the failure says nothing about the asked vehicle, group or article: callers stop the run instead of charging it. */
export class SourceUnreachable extends Error {}
/** Connect-stage failure codes: TLS certificate verification, DNS, refused / unreachable host, a local address the host lacks.
 *  ECONNRESET is not one: it also breaks an answer half-way, which is an ordinary failed request. */
const UNREACHABLE_CODES=new Set(['DEPTH_ZERO_SELF_SIGNED_CERT','SELF_SIGNED_CERT_IN_CHAIN','UNABLE_TO_VERIFY_LEAF_SIGNATURE',
 'UNABLE_TO_GET_ISSUER_CERT','UNABLE_TO_GET_ISSUER_CERT_LOCALLY','CERT_HAS_EXPIRED','CERT_NOT_YET_VALID','CERT_REVOKED','CERT_UNTRUSTED',
 'CERT_REJECTED','ERR_TLS_CERT_ALTNAME_INVALID','HOSTNAME_MISMATCH','ENOTFOUND','EAI_AGAIN','ECONNREFUSED','EHOSTUNREACH','ENETUNREACH',
 'EADDRNOTAVAIL','UND_ERR_CONNECT_TIMEOUT']);
/** The connect-stage code of a failed fetch (fetch wraps it as `TypeError: fetch failed` with the code on a cause), or null. */
export function unreachableCode(error:unknown):string|null{
 for(let e=error as {code?:unknown;cause?:unknown}|undefined,depth=0;e&&typeof e==='object'&&depth<4;e=e.cause as typeof e,depth++)
  if(typeof e.code==='string'&&UNREACHABLE_CODES.has(e.code))return e.code;
 return null;
}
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
    if(error instanceof SourceBlocked||error instanceof ArticleUnavailable||(error as Error).name==='TimeoutError')throw error;
    // An unreachable site gets the one retry too (a DNS hiccup passes), then is reported as such, not as this path's failure.
    if(attempt>=this.retries){const code=unreachableCode(error);throw code?new SourceUnreachable(`parts2world.com unreachable (${code}) for ${path}`,{cause:error}):error;}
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
