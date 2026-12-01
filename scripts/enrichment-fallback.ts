// One pass of the fallback source for products the Trodo worker could not find: spareto.com for jobs that are
// not_found or review, then photos for partial products without one (image only). otoparcasan.com was dropped:
// it blocked the worker from 2026-11-15 and its collection was stopped (#1492). The collectors skip products they already tried and
// products another source has meanwhile enriched, so a scheduled pass only searches new misses.
// A step that fails (a blocked source, a database outage) is reported and the next step still runs.
import {spawnSync} from 'node:child_process';
import {resolve} from 'node:path';

const root=resolve(import.meta.dirname,'..');
const steps:[string,string,string][]=[
 ['spareto','scripts/spareto-enrichment.ts','not_found'],['spareto','scripts/spareto-enrichment.ts','review'],
 ['image-fill','scripts/enrichment-image-fill.ts','partial'],
];
const limit=process.env.ENRICHMENT_FALLBACK_LIMIT||'1000';
// A time budget for the whole pass (headless task, #1567): each step gets what is left as --max-minutes, and the steps
// after it are skipped once it is spent. Unset = unbounded, as before.
const budgetMinutes=Number(process.env.ENRICHMENT_FALLBACK_MAX_MINUTES||0);
const deadline=budgetMinutes>0?Date.now()+budgetMinutes*60000:null;
console.log(JSON.stringify({fallback:'start',at:new Date().toISOString()}));
let failed=0;
for(const [source,script,status] of steps){
 const started=Date.now(),remaining=deadline===null?null:(deadline-started)/60000;
 if(remaining!==null&&remaining<=0){console.log(JSON.stringify({fallback:'step',source,status,skipped:'max-minutes'}));continue;}
 // The collectors read .env.local themselves through the parent's --env-file; the environment is passed through.
 const run=spawnSync(process.execPath,['--conditions=react-server','--import','tsx',resolve(root,script),'collect','--status',status,'--limit',limit,...remaining===null?[]:['--max-minutes',String(remaining)]],
  {cwd:root,env:process.env,stdio:'inherit'});
 if(run.status!==0)failed++;
 console.log(JSON.stringify({fallback:'step',source,status,exit:run.status,signal:run.signal,seconds:Math.round((Date.now()-started)/1000)}));
}
console.log(JSON.stringify({fallback:'done',failed,at:new Date().toISOString()}));
process.exitCode=failed?1:0;
