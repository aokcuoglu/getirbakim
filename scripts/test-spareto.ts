import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {buildData,firstPhoto,identify,sparetoTypeFromUrl,improvesPartial,sparetoComplete,parseFitment,parseProductPage,parseSearch,parseVehicleFrames,partQuery,resolveVehicles,searchPath} from '../src/modules/enrichment/spareto-adapter';
import {createFitmentMatcher} from '../src/modules/store/fitment-matcher';
import {typeSlug} from '../src/modules/enrichment/type-categories';
import {sourcePartQueries} from '../src/modules/enrichment/trodo-adapter';
import {enrichmentImportSchema,matchesEnrichment} from '../src/modules/store/enrichment-contract';
import {isMissingObject} from '../src/modules/enrichment/spareto-client';

const fixture=(name:string)=>readFile(`tests/fixtures/${name}`,'utf8');

test('search cards name the manufacturer and part number; broken cards are skipped',async()=>{
 assert.deepEqual(parseSearch(await fixture('spareto-search.html')),[
  {partNumber:'1.16046',brand:'DT SPARE PARTS',path:'/products/dt-shaft-seal-differential/1-16046'},
  {partNumber:'18796',brand:'FEBI BILSTEIN',path:'/products/febi-bilstein-shaft-seal/18796'}]);
 assert.equal(searchPath('82018654'),'/products?utf8=%E2%9C%93&keywords=82018654');
});

test('product pages keep part properties and split OE from cross-reference numbers',async()=>{
 const page=parseProductPage(await fixture('spareto-product.html'));
 assert.equal(page.brand,'DT SPARE PARTS');assert.equal(page.partNumber,'1.16046');
 assert.equal(page.image,'https://cdn.spareto.com/variants/images/000/292/567/original/converted.jpg?1676782835');
 assert.deepEqual(page.specifications,[['Inner Diameter','85 mm'],['Material','FKM (fluorocarbon rubber)']]);
 assert.deepEqual(page.oemNumbers,{SCANIA:['1380160','1502384']});
 assert.deepEqual(page.crossReferences,{CORTECO:['12017404','12018654','82018654'],LEMA:['12018654'],'FEBI BILSTEIN':['18796']});
 const data=buildData(page);
 assert.deepEqual(data.crossReferences['DT SPARE PARTS'],['1.16046']);
 assert.deepEqual(data.vehicles,[]);
});

test('product photos under variants/images_webp are read from itemprop, then og:image (#1076)',async()=>{
 const html=(await fixture('spareto-product.html')).replace(/<meta content='https:\/\/cdn\.spareto\.com\/variants\/images\/[^']+' (?:itemprop='image'|property='og:image')>/g,'');
 assert.equal(parseProductPage(html).image,null);
 const webp='https://cdn.spareto.com/variants/images_webp/002/077/378/original/tc3704-DBAF1309.webp?1793393325';
 assert.equal(parseProductPage(`<meta content='${webp}' itemprop='image'>`+html).image,webp);
 assert.equal(parseProductPage(`<meta content='${webp}' property='og:image'>`+html).image,webp);
});

test('identity prefers the same part, then a supplier OE number, then our own brand/part as a cross reference',async()=>{
 const page=parseProductPage(await fixture('spareto-product.html')),data=buildData(page);
 assert.deepEqual(identify({brand:'DT SPARE PARTS',code:'1.16046',oem:''},page,data),{type:'exact_part'});
 assert.deepEqual(identify({brand:'CORTECO',code:'COR 82018654',oem:'1502384'},page,data),
  {type:'oem_reference',reference:'1502384',supplierOem:'1502384',referenceSource:'supplier_oem'});
 const cross=identify({brand:'CORTECO',code:'COR 82018654',oem:''},page,data);
 assert.deepEqual(cross,{type:'cross_reference',reference:'82018654',referenceBrand:'CORTECO'});
 assert.equal(partQuery({brand:'CORTECO',code:'COR 82018654',oem:''}),'82018654');
 // The import contract re-verifies the stored basis against the stored data.
 const pkg=enrichmentImportSchema.parse({supplierItemId:'00000000-0000-4000-8000-000000000001',supplierCode:'COR 82018654',supplierBrand:'CORTECO',
  source:'https://spareto.com/products/dt-shaft-seal-differential/1-16046',sourceMethod:'test',manufacturer:page.brand,partNumber:page.partNumber,
  completeness:'partial',matchBasis:cross,data});
 assert.ok(matchesEnrichment({brand:'CORTECO',code:'COR 82018654',oem:''},pkg));
});

test('cross references never authorize another brand, a cross-reference OE number or an unlisted number',async()=>{
 const page=parseProductPage(await fixture('spareto-product.html')),data=buildData(page);
 // LEMA lists 12018654, but the supplier is FEBI; FEBI's own listed number is a different part.
 assert.equal(identify({brand:'FEBI',code:'FEBI 12018654',oem:''},page,data),null);
 assert.equal(identify({brand:'CORTECO',code:'COR 99999999',oem:''},page,data),null);
 // A supplier OEM found only in the cross-reference table is not an original OE number.
 assert.equal(identify({brand:'ELRING',code:'ELR 1',oem:'12017404'},page,data),null);
 // A supplier OEM equal to the donor's own part number is not an OE number either.
 assert.equal(identify({brand:'FEDERAL',code:'FM 06-879007.50',oem:'1.16046'},page,data),null);
 assert.equal(identify({brand:'OE-PSA',code:'1.16046',oem:''},page,data),null);
 assert.equal(matchesEnrichment({brand:'CORTECO',code:'COR 82018654',oem:''},{manufacturer:page.brand,partNumber:page.partNumber,
  data:{oemNumbers:{},crossReferences:{CORTECO:['12018654']}},matchBasis:{type:'cross_reference',reference:'82018654',referenceBrand:'CORTECO'}}),false);
});

test('a supplier number without the leading zero is the same part',async()=>{
 const page={...parseProductPage(await fixture('spareto-product.html')),brand:'FEBI BILSTEIN',partNumber:'02562',crossReferences:{}};
 assert.deepEqual(identify({brand:'FEBI',code:'FEBI 2562',oem:'',masterBrand:'FEBI'},page,buildData(page)),{type:'exact_part'});
});

test('a code prefixed with a brand name of several words is searched and matched without it (#1111)',async()=>{
 assert.deepEqual(sourcePartQueries('VICTOR REINZ','VICTOR REINZ 61-36960-00'),['61-36960-00','613696000','VICTOR REINZ 61-36960-00']);
 const page={...parseProductPage(await fixture('spareto-product.html')),brand:'VICTOR REINZ',partNumber:'61-36960-00',crossReferences:{}};
 assert.deepEqual(identify({brand:'VICTOR REINZ',code:'VICTOR REINZ 61-36960-00',oem:'',masterBrand:'VICTOR REINZ'},page,buildData(page)),{type:'exact_part'});
 assert.equal(identify({brand:'VICTOR REINZ',code:'VICTOR REINZ 61-36960-10',oem:'',masterBrand:'VICTOR REINZ'},page,buildData(page)),null);
 assert.equal(sparetoTypeFromUrl('https://spareto.com/products/reinz-gasket-cylinder-head/61-36960-00','VICTOR REINZ'),'gasket-cylinder-head');
});

test('unrecognized product pages fail instead of importing guessed identities',()=>{
 assert.throws(()=>parseProductPage('<html><h1>Not a product</h1></html>'),/Unrecognized spareto product page/);
});

test('vehicle frames are read per make and model, only from the product\'s own fitment paths',async()=>{
 assert.deepEqual(parseVehicleFrames(await fixture('spareto-vehicles.html')),[
  {make:'CHEVROLET',model:'AVEO',path:'/products/mann-filter-oil-filter/w-712-75/fitment?manufacturer_id=35&model_name=AVEO'},
  {make:'CHEVROLET',model:'AVEO / KALOS',path:'/products/mann-filter-oil-filter/w-712-75/fitment?manufacturer_id=35&model_name=AVEO+%2F+KALOS'},
  {make:'TESLA',model:'MODEL 3',path:'/products/bosch-brake-pad-set-disc-brake/0-986-460-087/fitment?manufacturer_id=54234&model_name=MODEL+3'}]);
 assert.deepEqual(parseProductPage(await fixture('spareto-product.html')).vehicleFrames,[]);
});

test('fitment rows keep months, kW, optional HP and ccm; rows without power are dropped',async()=>{
 assert.deepEqual(parseFitment(await fixture('spareto-fitment.html'),'CHEVROLET'),[
  {make:'CHEVROLET',name:'AVEO / KALOS Saloon (T250, T255) 1.4',from:'2005-03',to:'2013-05',kw:69,hp:94,cc:1399},
  {make:'CHEVROLET',name:'AVEO / KALOS Saloon (T250, T255) 1.4',from:'2005-03',to:null,kw:61,hp:null,cc:1399},
  {make:'CHEVROLET',name:'AVEO / KALOS Saloon (T200) 1.5',from:'2004-10',to:'2006-05',kw:63,hp:null,cc:1498}]);
});

test('a row takes fuel and HP only from a single catalog type; others stay unmatched',async()=>{
 const models=[{id:1,brand_id:1,brand:'CHEVROLET',display_brand:'Chevrolet',name:'AVEO / KALOS Saloon (T250, T255)'},
  {id:2,brand_id:1,brand:'CHEVROLET',display_brand:'Chevrolet',name:'AVEO / KALOS Saloon (T200)'},
  {id:3,brand_id:2,brand:'TESLA',display_brand:'Tesla',name:'MODEL 3 (5YJ3)'}];
 const type=(id:number,model_id:number,name:string,kwt:number,hp:number,cc:number|null,fuel_type:string,date_from:string,date_to:string|null)=>({id,model_id,name,kwt,hp,cc,fuel_type,date_from,date_to});
 const types=[type(10,1,'1.4',69,94,1399,'Petrol','2005-03','2013-05'),
  // The source still lists it in production; the catalog has closed it, and it is the only type with this start.
  type(11,1,'1.4',61,83,1399,'Petrol','2005-03','2011-12'),
  // Two catalog types share every attribute the source gives: ambiguous, so no fuel is borrowed.
  type(12,2,'1.5',63,86,1498,'Petrol','2004-10','2006-05'),type(13,2,'1.5',63,86,1498,'Petrol LPG','2004-10','2006-05'),
  type(14,3,'EV AWD',366,498,null,'Electric','2020-12',null)];
 const rows=parseFitment(await fixture('spareto-fitment.html'),'CHEVROLET');
 const tesla={make:'TESLA',name:'MODEL 3 (5YJ3) EV AWD',from:'2020-12',to:null,kw:366,hp:null,cc:null};
 const unknown={make:'CHEVROLET',name:'SPARK 1.0',from:'2010-03',to:null,kw:50,hp:68,cc:995};
 const result=resolveVehicles([...rows,rows[0],tesla,unknown],models,types);
 assert.equal(result.resolved,4);
 assert.deepEqual(result.vehicles.slice(0,2),[
  {model:'CHEVROLET AVEO / KALOS Saloon (T250, T255)',engineAndCodes:'1.4',fuel:'Petrol',kw:69,ps:94,cc:1399,from:'03/2005',to:'05/2013'},
  {model:'CHEVROLET AVEO / KALOS Saloon (T250, T255)',engineAndCodes:'1.4',fuel:'Petrol',kw:61,ps:83,cc:1399,from:'03/2005',to:null}]);
 assert.deepEqual(result.vehicles[2],{model:'CHEVROLET AVEO / KALOS Saloon (T200)',engineAndCodes:'1.5',fuel:'',kw:63,ps:86,cc:1498,from:'10/2004',to:'05/2006'});
 assert.deepEqual(result.vehicles[3],{model:'TESLA MODEL 3 (5YJ3)',engineAndCodes:'EV AWD',fuel:'Electric',kw:366,ps:498,cc:0,from:'12/2020',to:null});
 assert.equal(result.vehicles.length,5,'the repeated row is stored once');
 const match=createFitmentMatcher(models,types);
 // The fuel-less row fits both fuels (#1966): the matcher keeps it ambiguous rather than picking one.
 assert.deepEqual(result.vehicles.map(match).map(m=>m.status),['matched','matched','ambiguous','matched','model_missing']);
});

test('a re-collected partial replaces stored data only when it is complete or has more vehicles',()=>{
 assert.equal(improvesPartial({vehicles:0},{completeness:'partial',vehicles:12}),true);
 assert.equal(improvesPartial({vehicles:40},{completeness:'complete',vehicles:30}),true);
 assert.equal(improvesPartial({vehicles:12},{completeness:'partial',vehicles:12}),false);
 assert.equal(improvesPartial({vehicles:12},{completeness:'partial',vehicles:3}),false);
});

test('a spareto import without an image or listed vehicles stays partial',()=>{
 const full={models:2,modelsFetched:2,invalid:0,image:true,vehicles:30};
 assert.equal(sparetoComplete(full),true);
 assert.equal(sparetoComplete({...full,image:false}),false);
 assert.equal(sparetoComplete({...full,models:0,modelsFetched:0,vehicles:0}),false);
 assert.equal(sparetoComplete({...full,modelsFetched:1}),false);
 assert.equal(sparetoComplete({...full,invalid:1}),false);
});

test('stored URLs give the part type without the brand prefix spareto prints',async()=>{
 const type=(path:string,brand:string)=>sparetoTypeFromUrl('https://spareto.com/products/'+path+'/1-16046',brand);
 assert.equal(type('dt-shaft-seal-differential','DT SPARE PARTS'),'shaft-seal-differential');
 assert.equal(type('dt-spare-parts-flap-tow-hook','DT SPARE PARTS'),'flap-tow-hook');
 assert.equal(type('reinz-gasket-cylinder-head','VICTOR REINZ'),'gasket-cylinder-head');
 assert.equal(type('lemforder-tie-rod-end','LEMFÖRDER'),'tie-rod-end');
 assert.equal(type('meat-and-doria-oil-filter','MEAT & DORIA'),'oil-filter');
 assert.equal(type('herth-plus-buss-jakoparts-brake-disc','HERTH+BUSS JAKOPARTS'),'brake-disc');
 assert.equal(type('valeo-air-filter-1','VALEO'),'air-filter-1');
 // Brands spareto prints under its own prefix (#860); the plain brand words still work.
 assert.equal(type('ab-s-brake-disc','A.B.S.'),'brake-disc');
 assert.equal(type('mahle-original-radiator-engine-cooling','MAHLE'),'radiator-engine-cooling');
 assert.equal(type('mahle-piston','MAHLE'),'piston');
 assert.equal(type('contitech-timing-belt','CONTINENTAL CTAM'),'timing-belt');
 assert.equal(type('continental-ctam-v-ribbed-belt','CONTINENTAL CTAM'),'v-ribbed-belt');
 assert.equal(type('mahle-original-piston','KNECHT'),null);
 assert.equal(type('febi-bilstein-v-ribbed-belts','FEBI BILSTEIN'),'v-ribbed-belts');
 assert.equal(sparetoTypeFromUrl('https://spareto.com/vehicles/febi-bilstein-brake-disc','FEBI BILSTEIN'),null);
 assert.equal(sparetoTypeFromUrl('not a url','FEBI BILSTEIN'),null);
 // The worker names the type from the page's own part name.
 assert.equal(typeSlug(parseProductPage(await fixture('spareto-product.html')).name),'shaft-seal-differential');
});

test('built data carries the part type categories, none by default',async()=>{
 const page=parseProductPage(await fixture('spareto-product.html'));
 assert.deepEqual(buildData(page).categories,[]);
 const categories=[{source:'trodo' as const,id:10,name:'Brake discs',path:[{id:3,name:'Car parts'},{id:10,name:'Brake discs'}]}];
 assert.deepEqual(buildData(page,[],categories).categories,categories);
});

test('a 403 from the S3 origin is a missing photo; a Cloudflare 403 is a block (#1590)',()=>{
 const s3=new Headers({'content-type':'application/xml','x-amz-request-id':'5FHAH95KRNPXXD06',server:'cloudflare'});
 assert.equal(isMissingObject(403,s3),true);
 assert.equal(isMissingObject(403,new Headers({'content-type':'application/xml'})),true);
 assert.equal(isMissingObject(403,new Headers({'content-type':'text/html; charset=UTF-8',server:'cloudflare'})),false);
 assert.equal(isMissingObject(403,new Headers({'content-type':'application/xml','x-amz-request-id':'x','cf-mitigated':'challenge'})),false);
 assert.equal(isMissingObject(429,s3),false);
 assert.equal(isMissingObject(503,s3),false);
});

test('the probe photo is the first cdn photo the page links, src or srcset (#1590)',()=>{
 const html='<img srcset="https://cdn.spareto.com/variants/images_webp/004/280/479/small/15-00105-FFA97E0C.webp?1794388879 360w,https://cdn.spareto.com/variants/images_webp/004/280/479/medium/15-00105-FFA97E0C.webp?1794388879 720w" src="x">';
 assert.equal(firstPhoto(html),'https://cdn.spareto.com/variants/images_webp/004/280/479/small/15-00105-FFA97E0C.webp?1794388879');
 assert.equal(firstPhoto('<img src="https://cdn.spareto.com/variants/images/000/001/original/a.jpg?1">'),'https://cdn.spareto.com/variants/images/000/001/original/a.jpg?1');
 assert.equal(firstPhoto('<img src="https://example.com/variants/a.jpg">'),null);
});
