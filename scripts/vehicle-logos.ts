// Downloads vehicle make logos and registers them in data/brand-logos.json.
// Usage: node --import tsx scripts/vehicle-logos.ts path/to/sources.json
// sources.json maps a vehicle_brands display name to a logo URL (SVG, PNG or JPEG).
import {readFile,rm,writeFile} from "node:fs/promises";
import {z} from "zod";
import {compactLogo,fitImportedLogo,logoBoxes} from "../src/modules/store/logo-encode";
import {vectorLogo} from "../src/modules/store/logo-svg";
import {vehicleBrandSlug} from "../src/modules/store/vehicle-catalog";
import {downloadLogoSource} from "./logo-source";

const registryPath="data/brand-logos.json";
const sources=z.record(z.string().min(1),z.url()).parse(JSON.parse(await readFile(process.argv[2],"utf8")));
const registry=JSON.parse(await readFile(registryPath,"utf8")) as {vehicles:Record<string,unknown>};
const failures:string[]=[];

for(const [name,source] of Object.entries(sources)) {
  try {
    const input=await downloadLogoSource(source);
    // Same treatment as the existing set: trim outer padding, fit into the 2x vehicle box (logoBoxes.vehicle), keep colours and ratio.
    const {data:fitted}=await fitImportedLogo(input,logoBoxes.vehicle);
    const raster=await compactLogo(fitted);
    // An SVG source ships as sanitized SVG when that is smaller than the WebP (#1615).
    const {svg,reason}=await vectorLogo(input,logoBoxes.vehicle,raster.bytes);
    const out=svg ?? raster;
    const base=`/media/logos/vehicles/${vehicleBrandSlug(name)}`;
    const src=`${base}.${svg ? "svg" : "webp"}`;
    await writeFile("public"+src,out.bytes);
    await rm(`public${base}.${svg ? "webp" : "svg"}`,{force:true});
    registry.vehicles[name]={src,width:out.width,height:out.height,source,sha256:out.sha256};
    console.log(`${name}: ${src} ${out.width}x${out.height} (${reason})`);
  } catch(error) {failures.push(`${name}: ${(error as Error).message}`);}
}
await writeFile(registryPath,JSON.stringify(registry,null,2)+"\n");
if(failures.length) {console.error(failures.join("\n"));process.exitCode=1;}
