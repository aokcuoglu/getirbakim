"use client";

import {useActionState,useId,useState} from "react";
import Link from "next/link";
import {Star} from "lucide-react";
import {Button} from "@/components/ui/button";
import {Checkbox} from "@/components/ui/checkbox";
import {Input} from "@/components/ui/input";
import {Textarea} from "@/components/ui/textarea";
import {submitReview} from "@/app/(store)/siparis/[id]/degerlendirme/actions";
import {reviewNoticeText,type ReviewState} from "@/modules/store/review-text";
import {storeButton} from "@/components/store-button";
import {cn} from "@/lib/utils";

const initialState:ReviewState={status:"idle",message:""};

/**
 * Verified-purchase review of one order line (#1716). The server computes both masked names and passes them in, so the
 * full customer name never reaches the browser; the checkbox only chooses which one the preview shows and which is stored.
 */
export function ReviewForm({orderId,productId,productName,saved,maskedDefault,maskedFirstName,rulesHref}:{
  orderId:string;productId:string;productName:string;
  /** The buyer's earlier pending or rejected review, for editing. */
  saved:{rating:number;title:string;body:string;showFirstName:boolean}|null;
  maskedDefault:string;maskedFirstName:string;
  /** Link to the terms' review section, computed on the server so the legal text stays out of the client bundle. */
  rulesHref:string;
}) {
  const [state,action,pending]=useActionState(submitReview,initialState);
  const [rating,setRating]=useState(saved?.rating??0);
  const [title,setTitle]=useState(saved?.title??"");
  const [body,setBody]=useState(saved?.body??"");
  const [showFirstName,setShowFirstName]=useState(saved?.showFirstName??false);
  const id=useId();
  return <form action={action} aria-busy={pending} className="flex flex-col gap-4">
    <input type="hidden" name="orderId" value={orderId}/>
    <input type="hidden" name="productId" value={productId}/>
    <fieldset className="m-0 flex min-w-0 flex-col gap-1 border-0 p-0">
      <legend className="mb-1 p-0 text-sm leading-5 font-medium">Puanın<span className="sr-only"> ({productName}, 5 üzerinden)</span></legend>
      <div className="flex gap-1">
        {[1,2,3,4,5].map(value=><label key={value} className="relative flex size-11 cursor-pointer items-center justify-center rounded-[5px] focus-within:ring-3 focus-within:ring-ring/50">
          <input type="radio" name="rating" value={value} checked={rating===value} onChange={()=>setRating(value)} required className="absolute inset-0 size-full cursor-pointer opacity-0"/>
          <Star aria-hidden="true" className={cn("size-7 text-muted-foreground",value<=rating&&"fill-primary text-primary")}/>
          <span className="sr-only">{value} yıldız</span>
        </label>)}
      </div>
    </fieldset>
    <div className="flex flex-col gap-1.5">
      <label htmlFor={`${id}-title`} className="text-sm leading-5 font-medium">Başlık <span className="font-normal text-muted-foreground">(isteğe bağlı)</span></label>
      <Input id={`${id}-title`} name="title" value={title} onChange={event=>setTitle(event.target.value)} maxLength={80} className="h-12 rounded-[5px] bg-white px-3 text-sm"/>
    </div>
    <div className="flex flex-col gap-1.5">
      <label htmlFor={`${id}-body`} className="text-sm leading-5 font-medium">Yorumun <span className="font-normal text-muted-foreground">(isteğe bağlı)</span></label>
      <Textarea id={`${id}-body`} name="body" value={body} onChange={event=>setBody(event.target.value)} maxLength={2000} rows={4} className="min-h-24 rounded-[5px] bg-white px-3 py-2.5 text-sm"/>
    </div>
    <label className="flex min-h-11 items-start gap-2 text-[13px] leading-5"><Checkbox name="showFirstName" value="on" checked={showFirstName} onCheckedChange={checked=>setShowFirstName(checked===true)} className="mt-0.5"/><span>Adım görünsün (ör. Ahmet Y***)</span></label>
    <p className="text-[13px] leading-5 text-muted-foreground" aria-live="polite">Görünecek ad: <strong className="font-semibold text-foreground">{showFirstName?maskedFirstName:maskedDefault}</strong></p>
    <p className="text-[13px] leading-5 text-muted-foreground">{reviewNoticeText}</p>
    <div className="flex flex-wrap gap-x-4">
      <Button nativeButton={false} className={cn(storeButton({intent:"link",size:"md"}),"px-0 underline")} render={<Link href={rulesHref}/>}>Değerlendirme kuralları</Button>
      <Button nativeButton={false} className={cn(storeButton({intent:"link",size:"md"}),"px-0 underline")} render={<Link href="/kvkk-aydinlatma-metni"/>}>KVKK Aydınlatma Metni</Button>
    </div>
    <div><Button type="submit" disabled={pending} className={cn(storeButton({intent:"primary",size:"lg"}),"max-[600px]:w-full disabled:cursor-wait")}>{saved?"Değerlendirmeyi güncelle":"Değerlendirmeyi gönder"}</Button></div>
    <p className="sr-only" role="status" aria-live="polite">{pending?"Değerlendirmen gönderiliyor…":""}</p>
    {state.status==="success"&&<p className="rounded-[4px] bg-success-subtle px-3 py-2.5 text-[13px] leading-5 text-success" role="status">{state.message}</p>}
    {state.status==="error"&&<p className="text-[13px] leading-5 text-destructive-strong" role="alert">{state.message}</p>}
  </form>;
}
