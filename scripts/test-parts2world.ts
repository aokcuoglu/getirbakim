import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,readFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileCheckpoint,importFailureEntry} from '../src/modules/enrichment/parts2world-checkpoint';
import {blockCooldownActive,probeOutcome,runBudget} from '../src/modules/enrichment/parts2world-run-budget';
import {articleIdsFromUrl,articleInfoPath,articleInfoPattern,articleType,articleTypeAnswer,buildData,buildVehicles,identify,identifyBasis,imageUrl,madeBy,makerApplicability,oemBrandMakers,oemList,oemMatchedData,partCodeMakers,type SourceVehicle,parseArticleInfo,parts2worldComplete,productUrl,type CatalogType} from '../src/modules/enrichment/parts2world-adapter';
import {CANARY_PATH,OUTAGE_STREAK,OutageGuard,canaryPaths,canaryPathFromUrl,failureText,names529,openRow,runCanary,seen529,unavailableEntry} from '../src/modules/enrichment/parts2world-retry';
import {ArticleUnavailable,SourceBlocked} from '../src/modules/enrichment/parts2world-client';
import {createFitmentMatcher} from '../src/modules/store/fitment-matcher';
import {enrichmentImportSchema,manufacturerBrandKey,matchesEnrichment,matchesSupplierPart} from '../src/modules/store/enrichment-contract';

const fixture=async()=>JSON.parse(await readFile('tests/fixtures/parts2world-article-info.json','utf8'));
const catalogType:CatalogType={id:19013,brand:'BMW',model:'5 (E60)',name:'523 i',fuel_type:'Petrol',cc:2497,hp:177,kwt:130,date_from:'2005-01',date_to:'2007-03'};

test('article-info answers parse; an empty answer is no article',async()=>{
 const info=parseArticleInfo(await fixture())!;
 assert.equal(info.brand,'FEBI BILSTEIN');assert.equal(info.name,'171209');
 assert.equal(parseArticleInfo({data:null}),null);
 assert.equal(articleInfoPath(689320334,689320334,19013),'/api/v2/tecdoc/article-info/689320334/689320334/19013/');
 assert.ok(articleInfoPattern.test(articleInfoPath(1,2,3)));
 assert.ok(!articleInfoPattern.test('/api/v2/tecdoc/articles/1/2/'));
 assert.equal(productUrl({articleId:1,linkId:2,vehicleTypeId:3}),'https://www.parts2world.com/tecdoc/#/product?mod=3&link=2&id=1');
});

test('vehicles carry the TecDoc type id; known types take the catalog text, unknown ones keep the source text',async()=>{
 const info=parseArticleInfo(await fixture())!;
 const result=buildVehicles(info.applicability!,new Map([[catalogType.id,catalogType]]));
 assert.equal(result.total,3);assert.equal(result.known,1);assert.deepEqual(result.invalid,[]);
 assert.deepEqual(result.vehicles[0],{model:'BMW 5 (E60)',engineAndCodes:'523 i',fuel:'Petrol',kw:130,ps:177,cc:2497,from:'01/2005',to:'03/2007',typeId:19013});
 assert.equal(result.vehicles[1].typeId,22659);assert.equal(result.vehicles[1].model,'BMW 5 (E60)');
 // A duplicated type is listed once; a row without power is invalid and reported.
 const twice=buildVehicles([...info.applicability!,info.applicability![0],{...info.applicability![0],modificationId:999999,kwt:0}],new Map());
 assert.equal(twice.total,4);assert.equal(twice.vehicles.length,3);assert.equal(twice.invalid[0].typeId,999999);
});

test('the matcher links a source type id the catalog knows and falls back to names otherwise',()=>{
 const match=createFitmentMatcher([{id:1,brand_id:1,brand:'BMW',display_brand:'BMW',name:'5 (E60)'}],
  [{id:19013,model_id:1,name:'523 i',cc:2497,fuel_type:'Petrol',hp:177,kwt:130,date_from:'2005-01',date_to:'2007-03'}]);
 const vehicle={model:'SOMETHING ELSE',engineAndCodes:'x',fuel:'Petrol',kw:1,ps:1,cc:1,from:'01/2005',to:null};
 assert.deepEqual(match({...vehicle,typeId:19013},0),{sourceIndex:0,source:{...vehicle,typeId:19013},status:'matched',typeId:19013,candidateTypeIds:[19013]});
 assert.equal(match({...vehicle,typeId:4242},1).status,'model_missing');
 assert.equal(match({model:'BMW 5 (E60)',engineAndCodes:'523 i',fuel:'Petrol',kw:130,ps:177,cc:2497,from:'01/2005',to:'03/2007'},2).typeId,19013);
});

test('data keeps properties, EAN, OE numbers and cross references with the article itself',async()=>{
 const info=parseArticleInfo(await fixture())!,data=buildData(info);
 assert.deepEqual(data.specifications[0],['Cooling Hose','from engine to oil cooler and engine cooler']);
 assert.deepEqual(data.specifications.at(-1),['EAN','4054224712092']);
 assert.deepEqual(Object.keys(data.oemNumbers),['BMW']);
 assert.deepEqual(data.crossReferences['FEBI BILSTEIN'],['171209']);
 assert.deepEqual(data.crossReferences['BGA'],['DS6732R']);
 assert.equal(imageUrl(info),'https://www.parts2world.com/_debug/tecdoc-images/ea/4f/a8/ea4fa8f64f322f3bf05de83fa69b18ec.jpg');
 assert.equal(imageUrl({...info,partImages:[{image:'https://evil.example/x.jpg'}]}),null);
});

test('identity is the supplier brand and part on the live answer, prefixes and TecDoc brand names included',async()=>{
 const info=parseArticleInfo(await fixture())!;
 assert.ok(identify({brand:'FEBI',code:'FEBI 171209',oem:''},info));
 assert.ok(identify({brand:'FEBI BILSTEIN',code:'171209',oem:''},info));
 assert.ok(!identify({brand:'SWAG',code:'171209',oem:''},info));
 assert.ok(!identify({brand:'FEBI',code:'FEBI 171210',oem:''},info));
 assert.equal(manufacturerBrandKey('Schaeffler INA'),'INA');assert.equal(manufacturerBrandKey('AVA Clever Choice'),'AVA');
 assert.ok(matchesSupplierPart('INA','INA 529 0083 10','Schaeffler INA','529 0083 10'));
 const pkg=enrichmentImportSchema.parse({supplierItemId:'00000000-0000-4000-8000-000000000001',supplierCode:'FEBI 171209',supplierBrand:'FEBI',
  source:productUrl({articleId:689320334,linkId:689320334,vehicleTypeId:19013}),sourceMethod:'test',manufacturer:info.brand,partNumber:info.name,
  completeness:'partial',data:buildData(info,buildVehicles(info.applicability!,new Map()).vehicles)});
 assert.ok(matchesEnrichment({brand:'FEBI',code:'FEBI 171209',oem:''},pkg));
 assert.equal(pkg.data.vehicles[0].typeId,19013);
});

test('an original-part row matched through an OE number needs that number on the live answer (#394)',async()=>{
 const info=parseArticleInfo(await fixture())!;
 const row={brand:'OE-BMW',code:'11537522999',oem:'',oemReference:'11537522999'};
 const basis=identifyBasis(row,info);
 assert.deepEqual(basis,{type:'oem_reference',reference:'11537522999',supplierOem:'',referenceSource:'original_manufacturer_part_code'});
 assert.equal(identifyBasis({...row,code:'11537522998',oemReference:'11537522998'},info),null);
 assert.equal(identifyBasis({...row,oemReference:null},info),null);
 assert.equal(identifyBasis({...row,brand:'FEBI'},info),null);
 assert.deepEqual(identifyBasis({brand:'FEBI',code:'FEBI 171209',oem:'',oemReference:null},info),{type:'exact_part'});
 // The import contract accepts the package on that basis.
 assert.ok(matchesEnrichment(row,{manufacturer:info.brand,partNumber:info.name,data:buildData(info),matchBasis:basis!}));
});

test('ORIJINAL, WENDERPARTS and WENDER rows reach articles through the OE number in their part code (#396)',async()=>{
 const info=parseArticleInfo(await fixture())!;
 const genuine={brand:'ORIJINAL',code:'ORJINAL 11537522999',oem:'',oemReference:'11537522999'};
 const genuineBasis=identifyBasis(genuine,info);
 assert.deepEqual(genuineBasis,{type:'oem_reference',reference:'11537522999',supplierOem:'',referenceSource:'original_manufacturer_part_code'});
 assert.ok(matchesEnrichment(genuine,{manufacturer:info.brand,partNumber:info.name,data:buildData(info),matchBasis:genuineBasis!}));
 // A replica's code: maker prefix + the OE number it copies + a variant suffix.
 const replica={brand:'WENDERPARTS',code:'WENDERPARTS BA11537522999P1',oem:'',oemReference:'11537522999'};
 const replicaBasis=identifyBasis(replica,info);
 assert.deepEqual(replicaBasis,{type:'oem_reference',reference:'11537522999',supplierOem:'',referenceSource:'replica_part_code'});
 assert.ok(matchesEnrichment(replica,{manufacturer:info.brand,partNumber:info.name,data:buildData(info),matchBasis:replicaBasis!}));
 // Brands outside the rule and numbers the live answer does not list stay unmatched.
 assert.deepEqual(identifyBasis({...replica,brand:'WENDER',code:'WENDER E-BA11537522999'},info),replicaBasis);
 assert.deepEqual(identifyBasis({...replica,brand:'TAIWAN',code:'TAIWAN 11537522999'},info),replicaBasis);
 assert.equal(identifyBasis({...replica,brand:'LOCAL',code:'LOCAL 11537522999'},info),null);
 assert.equal(identifyBasis({...genuine,code:'ORJINAL 11537522998',oemReference:'11537522998'},info),null);
 assert.equal(identifyBasis({...genuine,oemReference:'11537522998'},info),null);
});

test('an OE-number match keeps only the part code maker\'s vehicles (#401)',()=>{
 assert.deepEqual(partCodeMakers({brand:'WENDERPARTS',code:'WENDERPARTS BA66209274428',oem:''}),['BMW','MINI']);
 assert.deepEqual(partCodeMakers({brand:'WENDER',code:'WENDER E-MA2928855422',oem:''}),['MERCEDES-BENZ','SMART']);
 assert.equal(partCodeMakers({brand:'WENDERPARTS',code:'WENDERPARTS JX7B13W029CF',oem:''}),null);
 assert.ok(partCodeMakers({brand:'OE-PSA',code:'9805463680',oem:''})!.includes('CITROEN'));
 assert.deepEqual(partCodeMakers({brand:'ORIJINAL',code:'ORJINAL 5K0807571J',oem:'',make:'VAG'}),['VW','AUDI','SEAT','SKODA','CUPRA','PORSCHE']);
 assert.equal(partCodeMakers({brand:'ORIJINAL',code:'ORJINAL 5K0807571J',oem:'',make:''}),null);
 assert.deepEqual(partCodeMakers({brand:'TAIWAN',code:'TAIWAN 55703231',oem:'',make:'OPEL'}),['OPEL','VAUXHALL']);
 assert.equal(partCodeMakers({brand:'TAIWAN',code:'TAIWAN 55703231',oem:'',make:'TESLA ELEKTRIKLI'}),null);
 assert.equal(partCodeMakers({brand:'FEBI',code:'FEBI 171209',oem:''}),null);
 assert.ok(madeBy(['CITROEN'],'CITROËN C4 II'));assert.ok(madeBy(['FORD'],'FORD OTOSAN'));assert.ok(madeBy(['MINI'],'MINI (GB) R56'));
 assert.ok(!madeBy(['MINI'],'MINIBUS X'));assert.ok(!madeBy(['DS'],'DSK 1'));
 // The catalog type's brand decides; a type the catalog lacks is read by the source's maker name.
 const rows=[{modificationId:19013,manuName:'X'},{modificationId:1,manuName:'VW'},{modificationId:2,manuName:'MINI'}] as SourceVehicle[];
 assert.deepEqual(makerApplicability(rows,['BMW','MINI'],new Map([[19013,catalogType]])).map(r=>r.modificationId),[19013,2]);
});

test('a supplier OE number reaches the article and keeps only the vehicles of the makers listing it (#418)',async()=>{
 const info=parseArticleInfo(await fixture())!;
 const row={brand:'MAHLE',code:'MAHLE OX 123',oem:'11 53 7 522 999, 7522999/KIT',oemReference:'11537522999'};
 const basis=identifyBasis(row,info);
 assert.deepEqual(basis,{type:'oem_reference',reference:'11537522999',supplierOem:row.oem,referenceSource:'supplier_oem'});
 assert.ok(matchesEnrichment(row,{manufacturer:info.brand,partNumber:info.name,data:buildData(info),matchBasis:basis!}));
 // The number must be the supplier's own and listed on the live answer.
 assert.equal(identifyBasis({...row,oem:'11537522998'},info),null);
 assert.equal(identifyBasis({...row,oemReference:'7522999'},info),null);
 assert.deepEqual(oemBrandMakers(info.oenNumbers,'11537522999'),['BMW','MINI']);
 assert.equal(oemBrandMakers(info.oenNumbers,'11537522998'),null);
 const listing=(brand:string)=>({...info,oenNumbers:[{brand,code:'1K0 129 620 D'},{brand:'PEUGEOT',code:'1444 TT'}]});
 assert.deepEqual(oemBrandMakers(listing('VW').oenNumbers,'1K0129620D'),['VW','AUDI','SEAT','SKODA','CUPRA','PORSCHE']);
 assert.deepEqual(oemBrandMakers(listing('CITROËN').oenNumbers,'1K0129620D'),['PEUGEOT','CITROEN','DS']);
 assert.deepEqual(oemBrandMakers(listing('TESLA').oenNumbers,'1K0129620D'),['TESLA']);
 assert.deepEqual(oemBrandMakers(listing('VAG').oenNumbers,'1K0129620D'),['VW','AUDI','SEAT','SKODA','CUPRA','PORSCHE']);
});

test('an OE-matched article keeps vehicles and image, not its EAN, properties or cross references (#422)',async()=>{
 const info=parseArticleInfo(await fixture())!;
 const data={...buildData(info),oemNumbers:{'MERCEDES-BENZ':['A0109978692'],HONDA:['38920-RCA-A01'],'FORD USA':['BR3Z-8620-E']}};
 assert.ok(data.specifications.length&&Object.keys(data.crossReferences).length);
 const kept=oemMatchedData(data,['MERCEDES-BENZ','SMART'],'A 010 997 86 92');
 assert.deepEqual(kept.specifications,[]);assert.deepEqual(kept.crossReferences,{});
 assert.deepEqual(kept.oemNumbers,{'MERCEDES-BENZ':['A0109978692']});
 // Without known makers only the matched number's brand stays; a stored package gives the makers back.
 assert.deepEqual(oemMatchedData(data,null,'38920RCAA01').oemNumbers,{HONDA:['38920-RCA-A01']});
 assert.deepEqual(oemMatchedData(data,['FORD'],'X').oemNumbers,{'FORD USA':['BR3Z-8620-E']});
 assert.deepEqual(oemBrandMakers(oemList(data.oemNumbers),'A0109978692'),['MERCEDES-BENZ','SMART']);
 // The import contract still accepts the stripped package.
 const row={brand:'C',code:'C 6PK 2150',oem:'A0109978692'};
 assert.ok(matchesEnrichment(row,{manufacturer:'GATES',partNumber:'6PK2138',data:kept,matchBasis:{type:'oem_reference',reference:'A0109978692',supplierOem:'A0109978692',referenceSource:'supplier_oem'}}));
});

test('complete needs an image and vehicles with no invalid rows',()=>{
 assert.ok(parts2worldComplete({image:true,vehicles:3,invalid:0}));
 assert.ok(!parts2worldComplete({image:false,vehicles:3,invalid:0}));
 assert.ok(!parts2worldComplete({image:true,vehicles:0,invalid:0}));
 assert.ok(!parts2worldComplete({image:true,vehicles:3,invalid:1}));
});

test('part types (#852): source URLs give back the archived ids; spareInfo is the type; packages carry categories',async()=>{
 const ids={articleId:689320334,linkId:689320335,vehicleTypeId:19013};
 assert.deepEqual(articleIdsFromUrl(productUrl(ids)),ids);
 assert.equal(articleIdsFromUrl('https://www.parts2world.com/tecdoc/#/product?mod=1&link=2'),null);
 assert.equal(articleIdsFromUrl('https://evil.example/tecdoc/#/product?mod=1&link=2&id=3'),null);
 assert.equal(articleIdsFromUrl(productUrl(ids)+'&x=1'),null);
 const raw=await fixture(),info=parseArticleInfo({data:{...raw.data,spareInfo:'  V-ribbed Belt '}})!;
 assert.equal(articleType(info),'V-ribbed Belt');
 assert.equal(articleType(parseArticleInfo({data:{...raw.data,spareInfo:' '}})!),null);
 assert.equal(articleType(parseArticleInfo({data:{...raw.data,spareInfo:null}})!),null);
 const categories=[{source:'trodo' as const,id:10,name:'Belts',path:[{id:3,name:'Car parts'},{id:10,name:'Belts'}]}];
 const data=buildData(info,[],categories);
 assert.deepEqual(data.categories,categories);
 assert.deepEqual(buildData(info).categories,[]);
 assert.deepEqual(oemMatchedData(data,['BMW'],'11287549588').categories,categories);
 const pkg=enrichmentImportSchema.parse({supplierItemId:'00000000-0000-4000-8000-000000000001',supplierCode:'171209',supplierBrand:'FEBI',
  source:productUrl(ids),sourceMethod:'test',manufacturer:info.brand,partNumber:info.name,matchBasis:{type:'exact_part'},completeness:'partial',data});
 assert.deepEqual(pkg.data.categories,categories);
});

test('fetch-types answers (#852): a 404 or empty answer is no article, a rejected one is invalid, never an error',async()=>{
 const raw=await fixture();
 assert.deepEqual(articleTypeAnswer(null),{kind:'none'});
 assert.deepEqual(articleTypeAnswer({data:null}),{kind:'none'});
 const named=articleTypeAnswer({data:{...raw.data,spareInfo:'Brake Disc'}});
 assert.equal(named.kind,'article');
 assert.equal(named.kind==='article'&&named.type,'Brake Disc');
 const fromFixture=articleTypeAnswer(raw);
 assert.equal(fromFixture.kind==='article'&&fromFixture.type,'Radiator Hose');
 const unnamed=articleTypeAnswer({data:{...raw.data,spareInfo:null}});
 assert.equal(unnamed.kind==='article'&&unnamed.type,null);
 for(const bad of [{},'<html>',{data:{id:'x'}}]){const answer=articleTypeAnswer(bad);assert.equal(answer.kind,'invalid');}
});

test('a first 529 is retried, a second is final (#1469)',()=>{
 const msg='HTTP 529 for /api/v2/tecdoc/article-info/1/2/3/';
 const first=unavailableEntry(msg,false),second=unavailableEntry(msg,true);
 assert.equal(first.outcome,'error');assert.equal(first.error,`Error: ${msg}`);assert.ok(names529(first));
 assert.equal(second.outcome,'not_found');assert.ok(names529(second));assert.match(second.error,/second HTTP 529/);
 const err529={outcome:'error',error:`Error: ${msg}`},fetchFailed={outcome:'error',error:'TypeError: fetch failed'};
 const final={outcome:'not_found',error:second.error};
 assert.ok(openRow(undefined,undefined,false));
 assert.ok(openRow(err529,undefined,false));assert.ok(seen529(err529,undefined));
 assert.ok(openRow(err529,err529,false));assert.ok(seen529(err529,err529));
 assert.ok(openRow(fetchFailed,undefined,false));assert.ok(!seen529(fetchFailed,undefined));
 assert.ok(!openRow(undefined,final,false));assert.ok(seen529(undefined,final));
 assert.ok(openRow(err529,fetchFailed,false));
 for(const text of['Error: read ECONNRESET','UND_ERR_SOCKET','TypeError: fetch failed (cause: DEPTH_ZERO_SELF_SIGNED_CERT self-signed certificate)','Error: getaddrinfo ENOTFOUND parts2world.com','UND_ERR_CONNECT_TIMEOUT'])
  assert.ok(openRow({outcome:'error',error:text},undefined,false),text);
 for(const text of['Error: HTTP 500 for /api/v2/x','SyntaxError: Unexpected token < in JSON','Error: HTTP 404 fetch failed','Error: Image URL rejected: https://x/lossless.jpg','TypeError: classList is undefined','TimeoutError: The operation was aborted due to timeout','Error: connect ETIMEDOUT','UND_ERR_HEADERS_TIMEOUT','TypeError: fetch failed (cause: UND_ERR_CONNECT_TIMEOUT Connect Timeout Error)','TypeError: fetch failed (cause: unexpected redirect)',undefined])
  assert.ok(!openRow({outcome:'error',error:text},undefined,false),String(text));
 assert.ok(!openRow({outcome:'not_found',error:'TypeError: fetch failed'},undefined,false));
 assert.ok(!openRow(fetchFailed,{outcome:'not_found'},false));assert.ok(!openRow(fetchFailed,{outcome:'error',error:'Error: HTTP 500 for /x'},false));
 assert.equal(failureText(new TypeError('fetch failed',{cause:Object.assign(new Error('self-signed certificate'),{code:'DEPTH_ZERO_SELF_SIGNED_CERT'})})),'TypeError: fetch failed (cause: DEPTH_ZERO_SELF_SIGNED_CERT self-signed certificate)');
 assert.equal(failureText(new Error('boom')),'Error: boom');
 for(const outcome of['collected','imported','skipped','not_found'])assert.ok(!openRow({outcome},undefined,false)&&!openRow(undefined,{outcome},false));
 assert.ok(openRow({outcome:'collected'},undefined,true));assert.ok(openRow(final,undefined,true));assert.ok(!openRow({outcome:'imported'},undefined,true));
});

const row=(n:number)=>({id:`r${n}`,queue:'pending',message:`HTTP 529 for ${n}`});
const fill=(guard:OutageGuard,count:number,seen:boolean)=>{let last;for(let i=0;i<count;i++)last=guard.answer529(row(i),seen);return last!;};

test('first-time 529s are recorded at once and still count toward the canary (#1484)',()=>{
 const guard=new OutageGuard(),first=guard.answer529(row(1),false);
 assert.deepEqual(first,{record:{...row(1),seenBefore:false},held:false,askCanary:false});
 assert.equal(guard.heldRows.length,0);
 assert.equal(fill(new OutageGuard(),OUTAGE_STREAK,false).askCanary,true);
});

test('second 529s are held until the run breaks, the canary is healthy or the pass ends (#1484)',()=>{
 const guard=new OutageGuard(),second=fill(guard,3,true);
 assert.equal(second.record,null);assert.equal(second.held,true);
 assert.deepEqual(guard.otherAnswer().map(h=>h.id),['r0','r1','r2'],'a non-529 answer flushes the held rows');
 assert.equal(guard.streak,0);assert.equal(guard.heldRows.length,0);
 fill(guard,2,true);
 assert.equal(guard.needsCanaryAtEnd,true,'end of pass with held rows needs a canary');
 assert.equal(guard.canaryHealthy().length,2);assert.equal(guard.needsCanaryAtEnd,false);
});

test('a healthy canary releases the held rows and resets the count; a failing one drops them (#1484)',()=>{
 const healthy=new OutageGuard();
 assert.equal(fill(healthy,OUTAGE_STREAK,true).askCanary,true);
 assert.equal(healthy.canaryHealthy().length,OUTAGE_STREAK);
 assert.equal(healthy.streak,0);
 assert.equal(healthy.answer529(row(99),true).askCanary,false,'the count starts over');
 const outage=new OutageGuard();
 fill(outage,OUTAGE_STREAK,true);
 outage.canaryFailed();
 assert.equal(outage.heldRows.length,0);assert.equal(outage.needsCanaryAtEnd,false,'dropped rows are never recorded');
});

test('held 529 rows stay open for the next pass because only their first-529 error entry exists (#1484)',()=>{
 const first=unavailableEntry('HTTP 529 for x',false);
 assert.ok(openRow({outcome:first.outcome,error:first.error},undefined,false));
 assert.ok(openRow({outcome:first.outcome,error:first.error},undefined,true));
});

test('the canary path comes from the newest collected product URL, else the fallback (#1484)',()=>{
 const url=(mod:number,id:number)=>`https://www.parts2world.com/tecdoc/#/product?mod=${mod}&link=${id}&id=${id}`;
 assert.equal(canaryPathFromUrl(url(10205,38010428)),'/api/v2/tecdoc/article-info/38010428/38010428/10205/');
 assert.equal(canaryPathFromUrl('https://x/tecdoc/#/product?mod=a&link=1&id=2'),null);
 assert.equal(canaryPathFromUrl('not a url'),null);
 assert.equal(canaryPathFromUrl(undefined),null);
 const at=(n:number)=>`2026-11-29T10:0${n}:00Z`;
 assert.deepEqual(canaryPaths([{url:url(1,2),at:at(5)},{url:url(3,4),at:at(1)}],[{url:url(5,6),at:at(9)}]),['/api/v2/tecdoc/article-info/2/2/1/',CANARY_PATH],'newest by at, not order');
 assert.deepEqual(canaryPaths([],[{url:url(5,6),at:at(2)},{url:url(7,8),at:at(3)},{url:undefined,at:at(9)}]),['/api/v2/tecdoc/article-info/8/8/7/',CANARY_PATH]);
 assert.deepEqual(canaryPaths([],[]),[CANARY_PATH]);
 assert.deepEqual(canaryPaths([{url:url(10205,38010428),at:at(1)}],[]),[CANARY_PATH],'no second ask when the first is the fallback');
 assert.ok(articleInfoPattern.test(CANARY_PATH));
});

test('a thrown non-529 failure keeps held rows and counts toward the streak (#1484)',()=>{
 const guard=new OutageGuard();
 fill(guard,OUTAGE_STREAK-1,true);
 assert.equal(guard.otherFailure().askCanary,true);
 assert.equal(guard.heldRows.length,OUTAGE_STREAK-1,'nothing released');
 assert.equal(guard.otherAnswer().length,OUTAGE_STREAK-1,'only a real answer releases');
});

test('the canary falls back to the fixed article before declaring an outage (#1484)',async()=>{
 const asked:string[]=[];
 const fails=async(path:string)=>{asked.push(path);throw new ArticleUnavailable('HTTP 529');};
 const both=await runCanary(fails,['/a/',CANARY_PATH]);
 assert.equal(both.status,'outage');assert.deepEqual(asked,['/a/',CANARY_PATH]);
 const second=await runCanary(async path=>{if(path==='/a/')throw new Error('timeout');return null;},['/a/',CANARY_PATH]);
 assert.equal(second.status,'healthy','a null (404) answer is healthy');
 const blocked=await runCanary(async()=>{throw new SourceBlocked('429');},['/a/',CANARY_PATH]);
 assert.equal(blocked.status,'blocked');
});

test('file checkpoint: latest entry per item, imported drops the package, unwritten keeps collected ones (#1567)',async()=>{
 const dir=await mkdtemp(join(tmpdir(),'p2w-checkpoint-'));
 try{
  const store=fileCheckpoint(join(dir,'nested','results.jsonl'));
  assert.equal((await store.latest()).size,0);
  await store.record({supplierItemId:'a',outcome:'error',error:'Error: HTTP 529 for /x'});
  await store.record({supplierItemId:'b',outcome:'collected',url:'https://www.parts2world.com/tecdoc/#/product?mod=3&link=2&id=1',package:{x:1}});
  await store.record({supplierItemId:'c',outcome:'collected',package:{x:2}});
  await store.record({supplierItemId:'c',outcome:'imported'});
  const latest=await store.latest();
  assert.equal(latest.get('a')?.outcome,'error');
  assert.equal(latest.get('c')?.outcome,'imported');assert.equal(latest.get('c')?.package,undefined);
  assert.deepEqual((await store.unwritten()).map(e=>e.supplierItemId),['b']);
  // openRow fed from the store's maps: a first 529 is open again, a collected/imported row is not, retry reopens all but imported.
  assert.equal(openRow(latest.get('a'),undefined,false),true);
  assert.equal(openRow(latest.get('b'),undefined,false),false);
  assert.equal(openRow(latest.get('c'),undefined,true),false);
  assert.equal(openRow(latest.get('b'),undefined,true),true);
  assert.equal(openRow(undefined,latest.get('b'),false),false,'a row the other lane has is not asked');
 }finally{await rm(dir,{recursive:true,force:true});}
});

test('run budget expires at the minute limit; no limit never expires',()=>{
 let at=1000;const now=()=>at;
 const budget=runBudget({maxMinutes:2,now});
 assert.equal(budget.expired(),false);at+=2*60000-1;assert.equal(budget.expired(),false);at+=1;assert.equal(budget.expired(),true);
 assert.equal(runBudget({now}).expired(),false);assert.equal(runBudget({maxMinutes:0,now}).expired(),false);
});

test('block cooldown: off at 0 hours, active only inside the window',()=>{
 const now=new Date('2026-12-01T12:00:00Z'),hoursAgo=(h:number)=>new Date(now.getTime()-h*3600000);
 assert.equal(blockCooldownActive(hoursAgo(1),0,now),false);
 assert.equal(blockCooldownActive(null,6,now),false);
 assert.equal(blockCooldownActive(hoursAgo(5.99),6,now),true);
 assert.equal(blockCooldownActive(hoursAgo(6),6,now),false);
});

test('probe outcome: healthy 0, blocked 3, any other failure 2',()=>{
 assert.deepEqual(probeOutcome(),{ok:true,exit:0});
 assert.deepEqual(probeOutcome(new SourceBlocked('HTTP 429')),{ok:false,exit:3});
 assert.deepEqual(probeOutcome(new ArticleUnavailable('HTTP 529')),{ok:false,exit:2});
 assert.deepEqual(probeOutcome(new Error('timeout')),{ok:false,exit:2});
});

test('an import exception is recorded as skipped in file mode and leaves the item open in db mode (#1567)',()=>{
 assert.deepEqual(importFailureEntry('file','a',Error('S3 down')),{supplierItemId:'a',outcome:'skipped',error:'Error: S3 down'});
 assert.equal(importFailureEntry('db','a',Error('S3 down')),null);
});
