/** Checkpoint rule for articles parts2world answers with HTTP 529 (#1469): the first one is an error that the next
 *  pass asks again, the second is final (not_found). Pure helpers plus the per-row job check of a collect pass. */
import {articleInfoPattern} from './parts2world-adapter';
type Tried={outcome:string;error?:string};
export const names529=(entry?:Tried)=>/\bHTTP 529\b/.test(entry?.error||'');
/** Whether a row still needs a request. Without retry a row is open when no checkpoint (own or the other egress's)
 *  has it, or when every entry it has is a 529 error; with retry anything not yet imported is open. */
export function openRow(own:Tried|undefined,other:Tried|undefined,retry:boolean){
 if(retry)return own?.outcome!=='imported';
 return [own,other].every(entry=>!entry||(entry.outcome==='error'&&names529(entry)));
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
/** The canary: the newest collected article of this run, else of the earlier checkpoint, else the fixed fallback. */
export function pickCanaryPath(runUrls:readonly(string|undefined)[],doneUrls:readonly(string|undefined)[]):string{
 for(const url of [...runUrls].reverse().concat([...doneUrls].reverse())){const path=canaryPathFromUrl(url);if(path)return path;}
 return CANARY_PATH;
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
 /** Any other answer (found, 404, mismatch, other error) ends the run: the held rows are released for recording. */
 otherAnswer():Held[]{return this.release();}
 /** The canary answered (whatever it said): the 529s are per article, the held rows are released. */
 canaryHealthy():Held[]{return this.release();}
 /** The canary failed: outage; held rows are dropped unrecorded. */
 canaryFailed():Held[]{const dropped=this.held;this.held=[];this.count=0;return dropped;}
 /** The pass ended normally. */
 finish():Held[]{return this.release();}
 private release(){const rows=this.held;this.held=[];this.count=0;return rows;}
}
