/** Time budget and stop signal of a bounded collect run (#1567); pure apart from the signal wiring. */
import {SourceBlocked} from './parts2world-client';
export function runBudget({maxMinutes,now=Date.now}:{maxMinutes?:number;now?:()=>number}){
 const deadline=maxMinutes&&maxMinutes>0?now()+maxMinutes*60000:null;
 return {expired:()=>deadline!==null&&now()>=deadline};
}
/** SIGTERM/SIGINT set a flag the run checks between rows, so the current row finishes. */
export function stopSignal(){
 const state={stopped:false};
 for(const signal of ['SIGTERM','SIGINT'] as const)process.once(signal,()=>{state.stopped=true;});
 return {stopped:()=>state.stopped};
}
/** A blocked run younger than `hours` keeps the next run from touching the site (0 = off). */
export function blockCooldownActive(lastBlockedAt:Date|null|undefined,hours:number,now:Date=new Date()){
 return hours>0&&Boolean(lastBlockedAt)&&now.getTime()-lastBlockedAt!.getTime()<hours*3600000;
}
/** Exit code of `probe`: 0 healthy (a 404 answer too, the site answered), 3 blocked (HTTP 403/429/503), 2 any other failure. */
export function probeOutcome(error?:unknown,isBlock:(error:unknown)=>boolean=e=>e instanceof SourceBlocked):{ok:boolean;exit:0|2|3}{
 if(error===undefined)return {ok:true,exit:0};
 return {ok:false,exit:isBlock(error)?3:2};
}
