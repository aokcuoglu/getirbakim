// One pass of the fallback source for products the Trodo worker could not find: spareto.com for jobs that are
// not_found or review, then photos for partial products without one (image only): first from their own stored spareto
// page (own-spareto, #1583), then by searching spareto for the rest. otoparcasan.com was dropped:
// it blocked the worker from 2026-11-15 and its collection was stopped (#1492). The collectors skip products they already tried and
// products another source has meanwhile enriched, so a scheduled pass only searches new misses.
// A step that fails (a blocked source, a database outage) is reported and the next step still runs.
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {resolve} from 'node:path';

const root=resolve(import.meta.dirname,'..');
// [source, script, command, status]
const steps:[string,string,string,string][]=[
 ['spareto','scripts/spareto-enrichment.ts','collect','not_found'],['spareto','scripts/spareto-enrichment.ts','collect','review'],
 ['image-fill','scripts/enrichment-image-fill.ts','own-spareto','partial'],['image-fill','scripts/enrichment-image-fill.ts','collect','partial'],
];
const limit=process.env.ENRICHMENT_FALLBACK_LIMIT||'1000';
// A time budget for the whole pass (headless task, #1567): each step gets what is left as --max-minutes, and the steps
// after it are skipped once it is spent. Unset = unbounded, as before.
const budgetMinutes=Number(process.env.ENRICHMENT_FALLBACK_MAX_MINUTES||0);
const deadline=budgetMinutes>0?Date.now()+budgetMinutes*60000:null;
// SIGTERM/SIGINT go on to the running step (its own handler finishes the current product); no further step starts.
let current:ReturnType<typeof spawn>|null=null,stopped=false;
for(const signal of ['SIGTERM','SIGINT'] as const)process.on(signal,()=>{stopped=true;current?.kill(signal);});
console.log(JSON.stringify({fallback:'start',at:new Date().toISOString()}));
let failed=0,lastExit:number|null=0;
for(const [source,script,command,status] of steps){
 if(stopped)break;
 const started=Date.now(),remaining=deadline===null?null:(deadline-started)/60000;
 if(remaining!==null&&remaining<=0){console.log(JSON.stringify({fallback:'step',source,command,status,skipped:'max-minutes'}));continue;}
 // The collectors read .env.local themselves through the parent's --env-file; the environment is passed through.
 current=spawn(process.execPath,['--conditions=react-server','--import','tsx',resolve(root,script),command,'--status',status,'--limit',limit,...remaining===null?[]:['--max-minutes',String(remaining)]],
  {cwd:root,env:process.env,stdio:'inherit'});
 const [code,signal]=await once(current,'close') as [number|null,NodeJS.Signals|null];
 current=null;lastExit=code;
 if(code!==0)failed++;
 console.log(JSON.stringify({fallback:'step',source,command,status,exit:code,signal,seconds:Math.round((Date.now()-started)/1000)}));
}
console.log(JSON.stringify({fallback:'done',failed,...stopped?{stopped:true}:{},at:new Date().toISOString()}));
// A stop request passes the step's own exit code on (0 after its clean stop); otherwise 1 when any step failed.
process.exitCode=stopped?lastExit??1:failed?1:0;
