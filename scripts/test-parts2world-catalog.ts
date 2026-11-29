import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {catalogPathPattern} from '../src/modules/enrichment/parts2world-adapter';
import {parts2worldCrawlLockNames,parts2worldLockNames} from '../src/modules/enrichment/parts2world-locks';
import {LaneGuard,articleRow,crawlOrder,leafGroupIds,parseArticleList,parseSpareGroups} from '../src/modules/enrichment/parts2world-catalog';

const fixture=(name:string)=>JSON.parse(readFileSync(`tests/fixtures/parts2world-catalog/${name}.json`,'utf8')) as unknown;

test('spare groups: parsed, leaves only and sorted',()=>{
 const groups=parseSpareGroups(fixture('spare-groups'));
 assert.equal(groups.length,5);
 assert.deepEqual(leafGroupIds(groups),[100354,100355,100862]);
 assert.deepEqual(parseSpareGroups({data:null}),[]);
});

test('article list: unknown keys are stripped, a null list is empty',()=>{
 const list=parseArticleList(fixture('articles'));
 assert.equal(list.length,3);
 assert.equal('price' in list[0],false);
 assert.deepEqual(parseArticleList({data:null}),[]);
 assert.throws(()=>parseArticleList({data:[{id:'x'}]}));
});

test('articleRow: keys, EAN filter, OE keys, image allowlist, first-seen ids',()=>{
 const row=articleRow(parseArticleList(fixture('articles'))[0],5600,100354)!;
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

test('crawlOrder: one representative per model, 2000+ first, density, id tie-break, B excludes A',()=>{
 const order=crawlOrder([
  {id:1,modelId:10,fitments:5,yearTo:'1999-12'},
  {id:2,modelId:10,fitments:50,yearTo:'2005-01'},
  {id:3,modelId:10,fitments:50,yearTo:null},
  {id:4,modelId:11,fitments:0,yearTo:'1990-01'},
  {id:5,modelId:12,fitments:7,yearTo:'2001-01-31'},
 ]);
 // Recent first (2,3,5), density desc then id; old after (1,4).
 assert.deepEqual(order.map(o=>o.id),[2,3,5,1,4]);
 assert.deepEqual(order.filter(o=>o.phase==='A').map(o=>o.id),[2,5,4]);
 assert.deepEqual(order.filter(o=>o.phase==='B').map(o=>o.id),[3,1]);
 assert.deepEqual(order.filter(o=>o.phase==='A').map(o=>o.rank),[0,1,2]);
 assert.deepEqual(order.filter(o=>o.phase==='B').map(o=>o.rank),[0,1]);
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
