import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createServer} from 'node:http';
import type {AddressInfo} from 'node:net';
import {catalogPathPattern} from '../src/modules/enrichment/parts2world-adapter';
import {crawlLaneEgress,parts2worldCrawlLockNames,parts2worldLockNames} from '../src/modules/enrichment/parts2world-locks';
import {TARGET_JOB_STATUSES,gtinValid,pickMatches,type Lookups,type MatchRow} from '../src/modules/enrichment/parts2world-catalog-match';
import {Parts2WorldClient,SourceUnreachable,unreachableCode} from '../src/modules/enrichment/parts2world-client';
import {walkGroups,type CrawlContext} from '../src/modules/enrichment/parts2world-crawl';
import {localAddressFetch} from '../src/modules/suppliers/egress-proxy';
import {EventEmitter} from 'node:events';
import {Pool} from 'pg';
import {logClientErrors} from '../src/modules/enrichment/source-lock';
import {CONSUMABLE_GROUP_IDS,LaneGuard,articleRow,consumablesFirst,crawlOrder,failedConsumables,leafGroupIds,parseArticleList,parseSpareGroups,passEnd} from '../src/modules/enrichment/parts2world-catalog';

const fixture=(name:string)=>JSON.parse(readFileSync(`tests/fixtures/parts2world-catalog/${name}.json`,'utf8')) as unknown;

test('spare groups: parsed, leaves only and sorted',()=>{
 const groups=parseSpareGroups(fixture('spare-groups'));
 assert.equal(groups.length,5);
 assert.deepEqual(leafGroupIds(groups),[100354,100355,100862]);
 assert.deepEqual(parseSpareGroups({data:null}),[]);
});

test('consumablesFirst: consumable groups first, each part keeps its order, the prefix is counted (#1539)',()=>{
 assert.deepEqual(consumablesFirst([10,20,100133,100259,30,102208]),{leaves:[100133,100259,102208,10,20,30],consumableCount:3});
 assert.deepEqual(consumablesFirst([10,20]),{leaves:[10,20],consumableCount:0});
 assert.deepEqual(consumablesFirst([]),{leaves:[],consumableCount:0});
 assert.deepEqual(consumablesFirst([104813,100259]),{leaves:[104813,100259],consumableCount:2});
 assert.equal(new Set(CONSUMABLE_GROUP_IDS).size,20);
});

test('failedConsumables: only consumable group ids, in the given order (#1541)',()=>{
 assert.deepEqual(failedConsumables([10,100133,20,100259]),[100133,100259]);
 assert.deepEqual(failedConsumables([10,20]),[]);
 assert.deepEqual(failedConsumables([]),[]);
});

test('passEnd: the consumable prefix until consumables-done, then the whole list (#1539)',()=>{
 const pending={consumable_count:3,consumables_done_at:null},done={consumable_count:3,consumables_done_at:new Date()};
 assert.equal(passEnd(pending,10),3);
 assert.equal(passEnd({consumable_count:0,consumables_done_at:null},10),0);
 assert.equal(passEnd(done,10),10,'the full pass runs to the end');
 assert.equal(passEnd({consumable_count:null,consumables_done_at:null},10),10,'a list stored before is walked once to the end');
 assert.equal(passEnd(done,2),2,'a --retry-failed list is walked whole');
 assert.equal(passEnd(pending,2),2,'never past the list');
});

test('article list: unknown keys are stripped, a null list is empty',()=>{
 const {articles:list,invalid}=parseArticleList(fixture('articles'));
 assert.equal(list.length,3);
 assert.equal(invalid,0);
 assert.equal('price' in list[0],false);
 assert.deepEqual(parseArticleList({data:null}),{articles:[],invalid:0});
 assert.throws(()=>parseArticleList({data:'x'}));
 const mixed=parseArticleList({data:[{id:'x'},...(fixture('articles') as {data:unknown[]}).data.slice(0,1)]});
 assert.equal(mixed.articles.length,1);
 assert.equal(mixed.invalid,1);
});

test('articleRow: keys, EAN filter, OE keys, image allowlist, first-seen ids',()=>{
 const row=articleRow(parseArticleList(fixture('articles')).articles[0],5600,100354)!;
 assert.equal(row.article_id,82059348);
 assert.equal(row.first_link_id,82059380);
 assert.equal(row.first_car_id,5600);
 assert.equal(row.first_group_id,100354);
 assert.equal(row.part_key,'AIAK001');
 assert.deepEqual(row.eans,['4045385095063']);
 assert.equal(row.oe_numbers.length,4);
 assert.ok(row.oe_keys.every(k=>/^[A-Z0-9]{5,}$/.test(k)));
 assert.ok(row.image_urls.every(u=>u.startsWith('/_debug/tecdoc-images/')));
 assert.equal(typeof row.properties,'object');
 const base={id:1,articleLinkId:2,name:'02562',brand:'FEBI',partProperties:['x'],
  eanNumbers:['123','4045385095063',4045385095063,'4045385095063'],partImages:[{image:'/evil/x.jpg'},{image:'/_debug/tecdoc-images/ab/cd.jpg'}],
  oenNumbers:[{brand:'A',code:'1-2 3'},{brand:'A',code:'ABC-12345'},{brand:'B',code:'abc 12345'}]};
 const r=articleRow(base,1,2)!;
 assert.equal(r.brand_key,'FEBIBILSTEIN');
 assert.equal(r.part_key,'2562');
 assert.equal(r.properties,null);
 assert.deepEqual(r.eans,['4045385095063']);
 assert.deepEqual(r.image_urls,['/_debug/tecdoc-images/ab/cd.jpg']);
 assert.deepEqual(r.oe_keys,['ABC12345']);
 assert.equal(articleRow({...base,name:'--'},1,2),null);
 assert.equal(articleRow({...base,brand:'  '},1,2),null);
});

test('catalogPathPattern: the five catalog paths only',()=>{
 for(const ok of['/api/v2/tecdoc/manufacturers/','/api/v2/tecdoc/models/5/','/api/v2/tecdoc/modifications/5/1557/','/api/v2/tecdoc/spare-groups/5600/','/api/v2/tecdoc/articles/5600/100354/'])assert.ok(catalogPathPattern.test(ok),ok);
 for(const bad of['/api/v2/tecdoc/article-info/1/2/3/','/api/v2/tecdoc/articles/5600/','/api/v2/tecdoc/models/x/','/other/manufacturers/','/api/v2/tecdoc/manufacturers/x/','/api/v2/tecdoc/spare-groups/5600/?a=1'])assert.equal(catalogPathPattern.test(bad),false,bad);
});

test('crawlOrder: popular brands first (any year), density, id tie-break, one representative per model, B excludes A',()=>{
 const order=crawlOrder([
  {id:1,modelId:10,fitments:5,popular:true},
  {id:2,modelId:10,fitments:50,popular:true},
  {id:3,modelId:10,fitments:50,popular:true},
  {id:4,modelId:11,fitments:900,popular:false},
  {id:5,modelId:12,fitments:0,popular:true},
  {id:6,modelId:11,fitments:0,popular:false},
 ]);
 // Popular (2,3,1,5) by density desc then id, others after (4,6) however dense.
 assert.deepEqual(order.map(o=>o.id),[2,3,1,5,4,6]);
 assert.deepEqual(order.filter(o=>o.phase==='A').map(o=>o.id),[2,5,4]);
 assert.deepEqual(order.filter(o=>o.phase==='B').map(o=>o.id),[3,1,6]);
 assert.deepEqual(order.filter(o=>o.phase==='A').map(o=>o.rank),[0,1,2]);
 assert.deepEqual(order.filter(o=>o.phase==='B').map(o=>o.rank),[0,1,2]);
});

test('LaneGuard: stops after the limit in a row, a success resets',()=>{
 const guard=new LaneGuard(3);
 assert.equal(guard.failure().stop,false);
 assert.equal(guard.failure().stop,false);
 guard.success();
 assert.equal(guard.failure().stop,false);
 assert.equal(guard.failure().stop,false);
 assert.equal(guard.failure().stop,true);
});

test('crawl locks differ from collect locks per lane',()=>{
 assert.deepEqual(parts2worldCrawlLockNames('direct'),{run:'parts2world-crawl',collectSource:'parts2world-source'});
 assert.deepEqual(parts2worldCrawlLockNames('proxy'),{run:'parts2world-crawl:proxy',collectSource:'parts2world-source:proxy'});
 for(const lane of['direct','proxy'] as const){
  assert.notEqual(parts2worldCrawlLockNames(lane).run,parts2worldLockNames(lane).run);
  assert.equal(parts2worldCrawlLockNames(lane).collectSource,parts2worldLockNames(lane).source);
 }
});

const row=(over:Partial<MatchRow>):MatchRow=>({id:'00000000-0000-0000-0000-000000000001',status:'pending',code:'AIAK001',brand:'AVA',oem:'',make:'',masterBrand:null,barcodes:[],...over});
const lookups=(over:Partial<Lookups>={}):Lookups=>({byKey:new Map(),byOe:new Map(),byEan:new Map(),...over});

test('gtinValid: check digit, length and zeros',()=>{
 assert.equal(gtinValid('4045385095063'),true);
 assert.equal(gtinValid('4045385095064'),false);
 assert.equal(gtinValid('00000000'),false);
 assert.equal(gtinValid('123456789'),false);
});

test('pickMatches: basis priority part number, OE, EAN',()=>{
 const article={articleId:11,brand:'AVA',part:'AIAK001'};
 const all=lookups({byKey:new Map([['AVA|AIAK001',article]]),byOe:new Map([['ABC12345',22]]),byEan:new Map([['4045385095063',33]])});
 const both=row({oem:'ABC12345',barcodes:['4045385095063']});
 assert.deepEqual(pickMatches([both],all),[{supplierItemId:both.id,articleId:11,basis:'part_number',reference:null,queued:true}]);
 const oe=row({code:'NOPE',oem:'ABC 12345',barcodes:['4045385095063']});
 assert.deepEqual(pickMatches([oe],all),[{supplierItemId:oe.id,articleId:22,basis:'oe',reference:'ABC12345',queued:true}]);
 const ean=row({code:'NOPE',barcodes:['4045385095063','1234']});
 assert.deepEqual(pickMatches([ean],all),[{supplierItemId:ean.id,articleId:33,basis:'ean',reference:'4045385095063',queued:false}]);
 assert.deepEqual(pickMatches([row({code:'NOPE',barcodes:['4045385095064']})],all),[]);
});

test('pickMatches: a key hit must be confirmed by brand and part, leading zeros and aliases hold',()=>{
 const febi={articleId:5,brand:'FEBI',part:'02562'};
 const hit=lookups({byKey:new Map([['FEBIBILSTEIN|2562',febi]])});
 assert.equal(pickMatches([row({brand:'FEBI',code:'2562'})],hit).length,1);
 assert.equal(pickMatches([row({brand:'BOSCH',code:'2562'})],hit).length,0);
});

test('pickMatches: only pending, not_found and partial jobs are matched',()=>{
 assert.deepEqual([...TARGET_JOB_STATUSES],['pending','not_found','partial']);
 const l=lookups({byKey:new Map([['AVA|AIAK001',{articleId:1,brand:'AVA',part:'AIAK001'}]])});
 for(const status of['complete','review','imported'])assert.deepEqual(pickMatches([row({status})],l),[],status);
 for(const status of TARGET_JOB_STATUSES)assert.equal(pickMatches([row({status})],l).length,1,status);
});

test('pickMatches: a TAIWAN code without a known maker gives no part-code OE match',()=>{
 const l=lookups({byOe:new Map([['ABC12345',9]])});
 assert.deepEqual(pickMatches([row({brand:'TAIWAN',code:'TAIWAN ABC12345',make:'UNKNOWN'})],l),[]);
 assert.equal(pickMatches([row({brand:'TAIWAN',code:'TAIWAN ABC12345',make:'FORD'})],l).length,1);
 assert.equal(pickMatches([row({brand:'OE-FD',code:'ABC-12345'})],l)[0].basis,'oe');
});

test('client slowdown: beside collect consecutive requests start at least two intervals apart (#1512)',async t=>{
 const starts:number[]=[];
 t.mock.method(globalThis,'fetch',async()=>{starts.push(Date.now());await new Promise(r=>setTimeout(r,60));return new Response('{"data":[]}',{status:200});});
 const client=new Parts2WorldClient(150,0);
 const path='/api/v2/tecdoc/manufacturers/';
 await client.catalog(path);await client.catalog(path);
 client.slowdown=2;
 await client.catalog(path);await client.catalog(path);
 const gaps=starts.slice(1).map((s,i)=>s-starts[i]);
 assert.ok(gaps[0]>=145&&gaps[0]<290,`normal gap ${gaps[0]}`);
 assert.ok(gaps[2]>=295,`slowed gap ${gaps[2]}`);
});

test('the vps lane is the proxy egress and shares its locks',()=>{
 assert.equal(crawlLaneEgress('direct'),'direct');
 assert.equal(crawlLaneEgress('proxy'),'proxy');
 assert.equal(crawlLaneEgress('vps'),'proxy');
 assert.deepEqual(parts2worldCrawlLockNames(crawlLaneEgress('vps')),parts2worldCrawlLockNames('proxy'));
});

test('the vps2 lane has its own egress, locks and label (#1547)',()=>{
 assert.equal(crawlLaneEgress('vps2'),'vps2');
 assert.deepEqual(parts2worldCrawlLockNames('vps2'),{run:'parts2world-crawl:vps2',collectSource:'parts2world-source:vps2'});
 assert.deepEqual(parts2worldLockNames('vps2'),{run:'parts2world-collect:vps2',source:'parts2world-source:vps2'});
 for(const other of['direct','proxy'] as const)assert.notEqual(parts2worldCrawlLockNames('vps2').run,parts2worldCrawlLockNames(other).run);
});

test('localAddressFetch connects from the given address and fails for one the host lacks',async()=>{
 const seen:string[]=[];
 const server=createServer((req,res)=>{seen.push(req.socket.remoteAddress??'');res.end('{"ok":true}');});
 await new Promise<void>(r=>server.listen(0,'127.0.0.1',r));
 try{
  const url=`http://127.0.0.1:${(server.address() as AddressInfo).port}/`;
  const response=await localAddressFetch('127.0.0.1',url);
  assert.deepEqual(await response.json(),{ok:true});
  assert.equal(seen[0].replace(/^::ffff:/,''),'127.0.0.1');
  // 192.0.2.1 (TEST-NET-1) is on no interface: the bind fails before any packet leaves.
  await assert.rejects(localAddressFetch('192.0.2.1',url));
 }finally{server.close();}
});

test('logClientErrors: a dropped checked-out client logs instead of throwing, idle errors too (#1556)',async()=>{
 const pool=new Pool(),logged:string[]=[];
 logClientErrors(pool,error=>logged.push(error.message));
 const client=new EventEmitter();
 assert.throws(()=>new EventEmitter().emit('error',new Error('bare')),/bare/);
 pool.emit('connect',client);
 assert.doesNotThrow(()=>client.emit('error',new Error('Connection terminated unexpectedly')));
 assert.doesNotThrow(()=>pool.emit('error',new Error('idle client dropped')));
 assert.deepEqual(logged,['Connection terminated unexpectedly','idle client dropped']);
 await pool.end();
});

// fetch wraps a connect-stage error as `TypeError: fetch failed` with the code on its cause (undici).
const fetchFailed=(code:string)=>Object.assign(new TypeError('fetch failed'),{cause:Object.assign(Error(code),{code})});

test('unreachableCode: certificate, DNS and refused connections count, a reset or HTTP failure does not (#1696)',()=>{
 assert.equal(unreachableCode(fetchFailed('DEPTH_ZERO_SELF_SIGNED_CERT')),'DEPTH_ZERO_SELF_SIGNED_CERT');
 assert.equal(unreachableCode(fetchFailed('ENOTFOUND')),'ENOTFOUND');
 assert.equal(unreachableCode(Object.assign(Error('connect'),{code:'ECONNREFUSED'})),'ECONNREFUSED');
 assert.equal(unreachableCode(fetchFailed('ECONNRESET')),null);
 assert.equal(unreachableCode(Error('HTTP 500 for /api/v2/tecdoc/spare-groups/1/')),null);
 assert.equal(unreachableCode(undefined),null);
});

test('client: a rejected certificate becomes SourceUnreachable, a reset stays an ordinary failure (#1696)',async t=>{
 const path='/api/v2/tecdoc/spare-groups/1/';
 const fetch=t.mock.method(globalThis,'fetch',async()=>{throw fetchFailed('DEPTH_ZERO_SELF_SIGNED_CERT');});
 const client=new Parts2WorldClient(0,0,undefined,undefined,0);
 await assert.rejects(client.catalog(path),(error:unknown)=>error instanceof SourceUnreachable&&/DEPTH_ZERO_SELF_SIGNED_CERT/.test(String(error)));
 fetch.mock.mockImplementation(async()=>{throw fetchFailed('ECONNRESET');});
 await assert.rejects(client.catalog(path),(error:unknown)=>error instanceof TypeError&&!(error instanceof SourceUnreachable));
});

test('walkGroups: an unreachable site stops the walk without touching the vehicle (#1696)',async()=>{
 const pool={connect:async()=>{throw Error('no database work expected');},query:async()=>{throw Error('no database work expected');}};
 const failed:number[]=[];
 const ctx={pool,client:{requests:0,catalog:async()=>{throw new SourceUnreachable('parts2world.com unreachable (DEPTH_ZERO_SELF_SIGNED_CERT)');}},
  guard:new LaneGuard(10),sweepGuard:new LaneGuard(10),sweep:{on:false},pause:async()=>{},stopping:()=>false,budgetLeft:()=>true} as unknown as CrawlContext;
 await assert.rejects(walkGroups(ctx,{id:1,leaves:[100,200],cursor:0,end:2,failed,delta:()=>0}),SourceUnreachable);
 assert.deepEqual(failed,[]);
});
