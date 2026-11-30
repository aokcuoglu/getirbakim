import {z} from 'zod';
import {enrichmentDataSchema,matchesSupplierPart,partCodeOems,supplierOemReferences,type EnrichmentData,type matchBasisSchema} from '../store/enrichment-contract';
type MatchBasis=z.infer<typeof matchBasisSchema>;

// parts2world.com runs ABCP's TecDoc module: a public JSON API behind its vehicle catalog (#382). It has no part-number
// search, so an article is reached by the ids of the old v1 catalog crawl (parts2world_articles), and identity is
// re-checked on the live answer. Vehicles carry the TecDoc type id (KType), which is our vehicle_types.id.
export const PARTS2WORLD='https://www.parts2world.com';
export const articleInfoPattern=/^\/api\/v2\/tecdoc\/article-info\/\d+\/\d+\/\d+\/$/;
/** The catalog walk's read-only paths (#1507): makes, models of a make, modifications of a model, spare groups of a
 *  vehicle type and the article list of one group for a vehicle type. article-info has its own pattern above. */
export const catalogPathPattern=/^\/api\/v2\/tecdoc\/(manufacturers\/|models\/\d+\/|modifications\/\d+\/\d+\/|spare-groups\/\d+\/|articles\/\d+\/\d+\/)$/;
export const articleInfoPath=(articleId:number|string,linkId:number|string,vehicleTypeId:number|string)=>
 `/api/v2/tecdoc/article-info/${articleId}/${linkId}/${vehicleTypeId}/`;
/** The page a person opens for the same article; stored as the enrichment's source. */
export const productUrl=(a:{articleId:number|string;linkId:number|string;vehicleTypeId:number|string})=>
 `${PARTS2WORLD}/tecdoc/#/product?mod=${a.vehicleTypeId}&link=${a.linkId}&id=${a.articleId}`;

const productUrlPattern=/^https:\/\/www\.parts2world\.com\/tecdoc\/#\/product\?mod=(\d+)&link=(\d+)&id=(\d+)$/;
/** The archived ids a stored source URL names (the inverse of productUrl), or null for any other URL. */
export function articleIdsFromUrl(sourceUrl:string){
 const m=productUrlPattern.exec(sourceUrl);
 return m?{vehicleTypeId:Number(m[1]),linkId:Number(m[2]),articleId:Number(m[3])}:null;
}

const text=z.string().transform(value=>value.replace(/<br\s*\/?>/gi,' ').replace(/<[^>]+>/g,' ').replace(/\s+/g,' ').trim());
const vehicleSchema=z.object({manuName:z.string(),modelName:z.string(),modificationId:z.number().int().positive(),modificationName:z.string(),
 cc:z.number().nullish(),fuelType:z.string().nullish(),hp:z.number().nullish(),kwt:z.number().nullish(),
 yearOfConstrFrom:z.string().nullish(),yearOfConstrTo:z.string().nullish()});
export const articleInfoSchema=z.object({data:z.object({
 id:z.number(),name:z.string(),brand:z.string(),spareInfo:z.string().nullish(),
 partProperties:z.union([z.record(z.string(),z.unknown()),z.array(z.unknown())]).nullish(),
 partImages:z.array(z.object({image:z.string(),thumb:z.string().nullish()})).nullish(),
 eanNumbers:z.array(z.unknown()).nullish(),
 oenNumbers:z.array(z.object({brand:z.string(),code:z.string()})).nullish(),
 applicability:z.array(vehicleSchema).nullish(),
 compabilityParts:z.array(z.object({brand:z.string(),article:z.string()})).nullish(),
}).nullable()});
export type ArticleInfo=NonNullable<z.infer<typeof articleInfoSchema>['data']>;
export type SourceVehicle=z.infer<typeof vehicleSchema>;
export type Supplier={brand:string;code:string;oem:string;masterBrand?:string|null;make?:string|null};
/** Our catalog's view of a vehicle type, for the vehicle rows' text. */
export type CatalogType={id:number;brand:string;model:string;name:string;fuel_type:string;cc:number|null;hp:number;kwt:number;date_from:string;date_to:string|null};

/** The article in the answer, or null when the API has none for these ids. */
export function parseArticleInfo(raw:unknown):ArticleInfo|null{return articleInfoSchema.parse(raw).data;}
export type ArticleTypeAnswer={kind:'article';info:ArticleInfo;type:string|null}|{kind:'none'}|{kind:'invalid';error:string};
/** A fetch-types answer (#852): the client's null (HTTP 404) and an empty answer are no article; an answer the schema
 *  rejects is invalid. Both are permanent for these ids, so they are stored without a name instead of re-asked. */
export function articleTypeAnswer(raw:unknown):ArticleTypeAnswer{
 if(raw===null)return {kind:'none'};
 const parsed=articleInfoSchema.safeParse(raw);
 if(!parsed.success)return {kind:'invalid',error:parsed.error.issues.map(i=>i.path.join('.')+': '+i.message).join('; ').slice(0,500)};
 return parsed.data.data?{kind:'article',info:parsed.data.data,type:articleType(parsed.data.data)}:{kind:'none'};
}

const monthYear=(value:string|null|undefined)=>{const m=/^(\d{4})-(\d{2})/.exec(value||'');return m?`${m[2]}/${m[1]}`:null;};
const normalize=(value:string)=>value.toUpperCase().replace(/[^A-Z0-9]/g,'');
/** Vehicle rows: a type our catalog knows is written with the catalog's names and figures (the matcher links it by
 *  its id either way); an unknown one keeps the source's, so it stays visible for review. */
const PSA=['PEUGEOT','CITROEN','DS'],MERCEDES=['MERCEDES-BENZ','SMART'],BMW=['BMW','MINI'],FIAT=['FIAT','ALFA ROMEO','LANCIA'],RENAULT=['RENAULT','DACIA'];
// Stellantis: recent Opels are PSA-based and carry PSA numbers; Opel's GM-era parts are shared with Chevrolet/Daewoo.
const OE_MAKERS:Record<string,string[]>={'OE-PSA':[...PSA,'OPEL','VAUXHALL'],'OE-OPEL':['OPEL','VAUXHALL','CHEVROLET','DAEWOO'],'OE-FD':['FORD'],'OE-HYU':['HYUNDAI','KIA'],'OE-MB':MERCEDES};
const PREFIX_MAKERS:Record<string,string[]>={BA:BMW,BN:BMW,MA:MERCEDES,MN:MERCEDES,RR:['LAND ROVER'],DG:['LAND ROVER'],FE:FIAT,RG:RENAULT,PP:['PORSCHE']};
const MAKE_MAKERS:Record<string,string[]>={VAG:['VW','AUDI','SEAT','SKODA','CUPRA','PORSCHE'],PSA,'PSA ELEKTRIKLI':PSA,RENAULT,'RENAULT ESKI':RENAULT,DACIA:RENAULT,
 HYUNDAI:['HYUNDAI','KIA'],KIA:['KIA','HYUNDAI'],OPEL:['OPEL','VAUXHALL'],FIAT,TOFAS:FIAT,FORD:['FORD'],NISSAN:['NISSAN'],TOYOTA:['TOYOTA','LEXUS'],
 BMW,MINI:BMW,MERCEDES,VOLVO:['VOLVO'],CHEVROLET:['CHEVROLET','DAEWOO'],HONDA:['HONDA'],MITSUBISHI:['MITSUBISHI'],'MITSUBISHI TICARI':['MITSUBISHI'],
 JEEP:['JEEP'],MAZDA:['MAZDA'],SUBARU:['SUBARU'],SUZUKI:['SUZUKI'],DAIHATSU:['DAIHATSU']};
const plain=(value:string)=>value.toUpperCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'').trim();
/** Vehicle makers a part code belongs to (#401): an OE-* label's maker, a Wender code's maker prefix, ORIJINAL's and
 *  TAIWAN's supplier make group. A match through that code's OE number keeps only their vehicles; null when the maker is unknown. */
export function partCodeMakers(supplier:Supplier):string[]|null{
 if(OE_MAKERS[supplier.brand])return OE_MAKERS[supplier.brand];
 if(supplier.brand==='WENDER'||supplier.brand==='WENDERPARTS'){
  const prefix=supplier.code.trim().match(supplier.brand==='WENDER'?/^WENDER\s+E-([A-Z]{2})/i:/^WENDERPARTS\s+([A-Z]{2})/i)?.[1]?.toUpperCase();
  return prefix?PREFIX_MAKERS[prefix]??null:null;
 }
 if(supplier.brand==='ORIJINAL'||supplier.brand==='TAIWAN')return MAKE_MAKERS[plain(supplier.make||'')]??null;
 return null;
}
/** A vehicle (catalog brand or source "maker model" name) belongs to one of the makers: "FORD OTOSAN", "MINI (GB)". */
export const madeBy=(makers:string[],name:string)=>{const value=plain(name);return makers.some(maker=>value===maker||value.startsWith(maker+' '));};
/** The application rows of the makers' vehicles, read by the catalog type's brand or else the source's maker name. */
export const makerApplicability=(rows:SourceVehicle[],makers:string[],catalog:Map<number,CatalogType>)=>
 rows.filter(row=>madeBy(makers,catalog.get(row.modificationId)?.brand??row.manuName));

export function buildVehicles(applicability:SourceVehicle[],catalog:Map<number,CatalogType>){
 const vehicles:EnrichmentData['vehicles']=[],invalid:{typeId:number;error:string}[]=[],seen=new Set<number>();let known=0;
 for(const row of applicability){
  if(seen.has(row.modificationId))continue;seen.add(row.modificationId);
  const type=catalog.get(row.modificationId);
  if(type)known++;
  const vehicle=type?{model:`${type.brand} ${type.model}`,engineAndCodes:type.name,fuel:type.fuel_type,kw:type.kwt,ps:type.hp,cc:type.cc??0,
   from:monthYear(type.date_from),to:monthYear(type.date_to),typeId:type.id}
   :{model:`${row.manuName} ${row.modelName}`,engineAndCodes:row.modificationName,fuel:row.fuelType??'',kw:row.kwt??0,ps:row.hp??0,cc:row.cc??0,
    from:monthYear(row.yearOfConstrFrom),to:monthYear(row.yearOfConstrTo),typeId:row.modificationId};
  const parsed=enrichmentDataSchema.shape.vehicles.element.safeParse(vehicle);
  if(parsed.success)vehicles.push(parsed.data);
  else invalid.push({typeId:row.modificationId,error:parsed.error.issues.map(i=>i.path.join('.')+': '+i.message).join('; ')});
 }
 return {vehicles,invalid,known,total:seen.size};
}

const group=(pairs:[string,string][])=>{
 const groups:Record<string,string[]>={};
 for(const [brand,value] of pairs){const b=brand.trim(),v=value.trim();if(!b||!v||v.length>120)continue;
  if(!groups[b])groups[b]=[];if(!groups[b].includes(v)&&groups[b].length<500)groups[b].push(v);}
 return groups;
};
/** The TecDoc generic article name of the answer ("V-ribbed Belt", always English, #852), or null. */
export const articleType=(info:ArticleInfo)=>info.spareInfo?.trim()||null;
export function buildData(info:ArticleInfo,vehicles:EnrichmentData['vehicles']=[],categories:EnrichmentData['categories']=[]):EnrichmentData{
 const properties=info.partProperties&&!Array.isArray(info.partProperties)?Object.entries(info.partProperties):[];
 const specifications:[string,string][]=[];
 for(const [label,value] of properties){
  const key=text.parse(label).slice(0,200),val=typeof value==='string'||typeof value==='number'?text.parse(String(value)).slice(0,5000):'';
  if(key&&val&&!specifications.some(([k,v])=>k===key&&v===val))specifications.push([key,val]);
 }
 const eans=(info.eanNumbers||[]).map(String).filter(v=>/^\d{8,14}$/.test(v));
 if(eans.length)specifications.push(['EAN',[...new Set(eans)].join(', ')]);
 // The article's own number is a cross reference of ours as well, as with the other sources.
 const cross=(info.compabilityParts||[]).map(p=>[p.brand,p.article] as [string,string]);
 if(!cross.some(([,v])=>normalize(v)===normalize(info.name)))cross.push([info.brand,info.name]);
 return enrichmentDataSchema.parse({specifications:specifications.slice(0,100),oemNumbers:group((info.oenNumbers||[]).map(o=>[o.brand,o.code])),
  crossReferences:group(cross),vehicles,vehicleModels:[],categories});
}

/** Only the supplier's own brand and part number identify an archived article: its ids came from a catalog crawl,
 *  so the live answer must still name the same part. */
export const identify=(supplier:Supplier,info:ArticleInfo)=>matchesSupplierPart(supplier.brand,supplier.code,info.brand,info.name,supplier.masterBrand);
/** The import basis the live answer proves: the supplier's own brand/part, or for a row whose part code carries an OE
 *  number (OE-*, #394; ORIJINAL/WENDERPARTS, #396) the article listing that number among its OE numbers. */
export function identifyBasis(supplier:Supplier&{oemReference?:string|null},info:ArticleInfo):MatchBasis|null{
 if(identify(supplier,info))return {type:'exact_part'};
 const wanted=supplier.oemReference?normalize(supplier.oemReference):'';
 if(!wanted||!(info.oenNumbers||[]).some(o=>normalize(o.code)===wanted))return null;
 const own=partCodeOems(supplier.brand,supplier.code).find(r=>normalize(r.reference)===wanted);
 if(own)return {type:'oem_reference',reference:own.reference,supplierOem:supplier.oem,referenceSource:own.source};
 // One of the OE numbers the supplier lists for the product (#418).
 return supplierOemReferences(supplier.oem).includes(wanted)
  ?{type:'oem_reference',reference:supplier.oemReference!,supplierOem:supplier.oem,referenceSource:'supplier_oem'}:null;
}
/** The makers whose OE number the live answer (or a stored package) lists as `reference` (VW → the VAG group): a supplier OE match has no
 *  maker in its part code, so the answer's own OE brands decide which of the article's vehicles apply (#418). */
export function oemBrandMakers(oens:{brand:string;code:string}[]|null|undefined,reference:string):string[]|null{
 const wanted=normalize(reference),makers=new Set<string>();
 for(const brand of new Set((oens||[]).filter(o=>normalize(o.code)===wanted).map(o=>plain(o.brand)).filter(Boolean))){
  const group=MAKE_MAKERS[brand]??Object.values(MAKE_MAKERS).find(g=>g.some(maker=>brand===maker||brand.startsWith(maker+' ')));
  for(const maker of group??[brand])makers.add(maker);
 }
 return makers.size?[...makers]:null;
}

/** An OE-matched article is another product (#422): its vehicles and image apply, its EAN, properties (a 2138 mm belt
 *  for our 2150 mm one) and cross references do not. OE numbers stay for the makers and the matched number itself. */
export function oemMatchedData(data:EnrichmentData,makers:string[]|null,reference:string):EnrichmentData{
 const wanted=normalize(reference);
 const oemNumbers=Object.fromEntries(Object.entries(data.oemNumbers).filter(([brand,codes])=>(makers&&madeBy(makers,brand))||codes.some(code=>normalize(code)===wanted)));
 return {...data,specifications:[],crossReferences:{},oemNumbers};
}
/** A stored package's OE numbers as the answer's brand/code list. */
export const oemList=(oemNumbers:Record<string,string[]>)=>Object.entries(oemNumbers).flatMap(([brand,codes])=>codes.map(code=>({brand,code})));

/** The first product photo as an absolute URL on the site's own image path. */
export function imageUrl(info:ArticleInfo){
 const path=info.partImages?.find(i=>/^\/_debug\/tecdoc-images\/[0-9a-f/]+\.(?:jpe?g|png|webp)$/i.test(i.image))?.image;
 return path?PARTS2WORLD+path:null;
}

/** Complete means an image and vehicles, with every listed vehicle row valid. Vehicle types our catalog does not know
 *  yet are kept as unmatched rows and do not make the product partial: no other source would add them. */
export const parts2worldComplete=(c:{image:boolean;vehicles:number;invalid:number})=>c.image&&c.vehicles>0&&!c.invalid;
