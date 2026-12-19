"use client";
import {useEffect,useState} from "react";

/** Exit length in ms. Keep equal to the `data-[state=closed]:duration-120` class of the menus (Tailwind needs the literal class). */
export const PRESENCE_EXIT_MS=120;

/**
 * Keeps an overlay's data mounted through its exit transition (#1969). `value` is the open state (null = closed);
 * `value` of the result is the live value while open and the last one during the exit, `state` drives `data-state` styles.
 * The "open" state is applied two frames after mount so the enter transition also plays on the first open.
 */
export function usePresence<T>(value:T|null,exitMs=PRESENCE_EXIT_MS):{value:T|null;state:"open"|"closed"}{
 const [held,setHeld]=useState<T|null>(value);
 const [entered,setEntered]=useState(false);
 const present=value!==null;
 if(present&&held!==value)setHeld(value);
 useEffect(()=>{
  if(present){
   let inner=0;
   const outer=requestAnimationFrame(()=>{inner=requestAnimationFrame(()=>setEntered(true));});
   return()=>{cancelAnimationFrame(outer);cancelAnimationFrame(inner);};
  }
  const timer=setTimeout(()=>{setHeld(null);setEntered(false);},exitMs);
  return()=>clearTimeout(timer);
 },[present,exitMs]);
 return {value:value??held,state:present&&entered?"open":"closed"};
}
