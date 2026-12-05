/** Checkpoint rule for articles parts2world answers with HTTP 529 (#1469): the first one is an error that the next
 *  pass asks again, the second is final (not_found). Pure helpers plus the per-row job check of a collect pass. */
import {articleInfoPattern} from './parts2world-adapter';
import {SourceBlocked} from './parts2world-client';
type Tried={outcome:string;error?:string};
export const names529=(entry?:Tried)=>/\bHTTP 529\b/.test(entry?.error||'');
/** A connection-level failure that got no HTTP answer at all (#1656): undici's bare `fetch failed` (it throws that for
 *  connect, TLS and DNS errors), a socket error code or a TLS/certificate error. The site said nothing about the
 *  article, so the row is asked again. Not one: an `HTTP <status>` error, a redirect (an answer under `redirect:'error'`),
 *  a parse error, and any timeout (an article that always times out must not cost a request every pass). */
export const namesNetworkFailure=(entry?:Tried)=>{
 const text=entry?.error||'';
 if(/\bHTTP \d{3}\b|unexpected redirect/i.test(text)||/TimeoutError|aborted due to timeout|\bETIMEDOUT\b|UND_ERR_\w*TIMEOUT/.test(text))return false;
 return /fetch failed/i.test(text)||/\bE(?:CONNRESET|CONNREFUSED|NOTFOUND|AI_AGAIN|PIPE|HOSTUNREACH|NETUNREACH)\b|UND_ERR_(?:SOCKET|CONNECT)\b|\bCERT_|SELF_SIGNED|UNABLE_TO_VERIFY|ERR_TLS|ERR_SSL_|\bSSL\b|SSL routines|\bcertificate\b/.test(text);
};
/** Error text of a failed request for the checkpoint: `String(error)`, plus undici's `error.cause` (the real reason behind
 *  `TypeError: fetch failed`) when there is one. The prefix stays, so `namesNetworkFailure` matches it. */
export function failureText(error:unknown):string{
 const cause=error instanceof Error?error.cause:undefined;
 if(!cause)return String(error);
 const code=(cause as {code?:unknown}).code;
 const detail=[typeof code==='string'?code:'',cause instanceof Error?cause.message:String(cause)].filter(Boolean).join(' ');
 return `${String(error)} (cause: ${detail})`;
}
/** Whether a row still needs a request. Without retry a row is open when every checkpoint entry it has (own or the other
 *  egress's) is absent or an error that got no usable answer: an HTTP 529 or a connection-level failure (timeouts and HTTP errors are not); with retry anything not
 *  yet imported is open. */
export function openRow(own:Tried|undefined,other:Tried|undefined,retry:boolean){
 if(retry)return own?.outcome!=='imported';
 return [own,other].every(entry=>!entry||(entry.outcome==='error'&&(names529(entry)||namesNetworkFailure(entry))));
}
/** A 529 was already recorded for the row in either checkpoint, whatever its outcome. */
export const seen529=(own?:Tried,other?:Tried)=>names529(own)||names529(other);
/** The checkpoint entry for a 529: the first stays an error, the second is final. */
export function unavailableEntry(message:string,seenBefore:boolean):{outcome:'not_found'|'error';error:string}{
 return seenBefore
  ?{outcome:'not_found',error:`${message}; second HTTP 529, article unavailable at parts2world`}
  :{outcome:'error',error:`Error: ${message}`};
}
/** A pass's row is still worth a request: its job is open and no parts2world attempt other than a block was
 *  recorded since the pass started, so a row the other egress's worker tried during the run costs nothing. */
export const rowStillOpenSql=`SELECT 1 FROM product_enrichment_jobs j WHERE j.supplier_item_id=$1 AND j.status=$2 AND NOT EXISTS(SELECT 1 FROM enrichment_source_attempts a WHERE a.supplier_item_id=j.supplier_item_id AND a.source='parts2world' AND a.outcome<>'blocked' AND a.attempted_at>=$3)`;
/** Consecutive HTTP 529 answers (first or second time) that make a pass ask a canary article. */
export const OUTAGE_STREAK=25;
/** Fallback canary when the checkpoint holds no collected article. */
export const CANARY_PATH='/api/v2/tecdoc/article-info/38010428/38010428/10205/';
/** The article-info path of a checkpoint entry's product URL (`.../product?mod=M&link=L&id=A`), or null when it is none. */
export function canaryPathFromUrl(url?:string):string|null{
 if(!url)return null;
 let params:URLSearchParams;
 try{params=new URL(url.replace('/#/','/')).searchParams;}catch{return null;}
 const [mod,link,id]=['mod','link','id'].map(key=>params.get(key));
 const path=`/api/v2/tecdoc/article-info/${id}/${link}/${mod}/`;
 return mod&&link&&id&&articleInfoPattern.test(path)?path:null;
}
/** The canary paths in asking order: the newest collected article of this run (by `at`), else the newest of the earlier
 *  checkpoint, then the fixed fallback (a second opinion; skipped when the first already is the fallback). */
export function canaryPaths(runEntries:readonly {url?:string;at:string}[],doneEntries:readonly {url?:string;at:string}[]):string[]{
 const newest=(entries:readonly {url?:string;at:string}[])=>entries.filter(e=>canaryPathFromUrl(e.url)).sort((x,y)=>y.at.localeCompare(x.at))[0];
 const first=canaryPathFromUrl((newest(runEntries)||newest(doneEntries))?.url);
 return first&&first!==CANARY_PATH?[first,CANARY_PATH]:[CANARY_PATH];
}
/** Asks the canary paths in turn. Any answer, a 404/null included (the site answered), is healthy. A block answer ends
 *  at once; otherwise it is an outage only when every path fails. */
export async function runCanary(ask:(path:string)=>Promise<unknown>,paths:readonly string[]):Promise<{status:'healthy'}|{status:'blocked'|'outage';error:unknown}>{
 let last:unknown;
 for(const path of paths){
  try{await ask(path);return {status:'healthy'};}
  catch(error){if(error instanceof SourceBlocked)return {status:'blocked',error};last=error;}
 }
 return {status:'outage',error:last};
}
export type Held={id:string;queue:string;message:string};
export type Answer529={record:null|{id:string;queue:string;message:string;seenBefore:boolean};held:boolean;askCanary:boolean};
/** Outage guard of a collect pass (#1484). A second HTTP 529 is final (#1469), but a site-wide outage would turn a whole
 *  retry pass into permanent not_found. So second 529s are held back while a run of 529s is open: a non-529 answer, a
 *  healthy canary or the end of the pass releases them to be recorded; a failing canary drops them (their earlier first
 *  529 error entry keeps them open for the next pass). First-time 529s are recorded at once as errors. */
export class OutageGuard{
 private count=0;private held:Held[]=[];
 constructor(readonly limit=OUTAGE_STREAK){}
 get streak(){return this.count;}
 get heldRows():readonly Held[]{return this.held;}
 /** An HTTP 529 answer: what to record now, whether it is held, and whether the canary must be asked. */
 answer529(row:Held,seenBefore:boolean):Answer529{
  this.count++;
  if(seenBefore)this.held.push(row);
  return {record:seenBefore?null:{...row,seenBefore},held:seenBefore,askCanary:this.count>=this.limit};
 }
 /** A real answer (article JSON, mismatch included, or a 404/null) ends the run: the held rows are released for recording. */
 otherAnswer():Held[]{return this.release();}
 /** A thrown non-529 failure (5xx, timeout, network, parse) is no answer: held rows stay held and the run goes on. */
 otherFailure():{askCanary:boolean}{this.count++;return {askCanary:this.count>=this.limit};}
 /** The canary answered (whatever it said): the 529s are per article, the held rows are released. */
 canaryHealthy():Held[]{return this.release();}
 /** The canary failed: outage; held rows are dropped unrecorded. */
 canaryFailed():Held[]{const dropped=this.held;this.held=[];this.count=0;return dropped;}
 /** The pass ended normally: held rows still need a canary before they may be recorded. */
 get needsCanaryAtEnd(){return this.held.length>0;}
 private release(){const rows=this.held;this.held=[];this.count=0;return rows;}
}
