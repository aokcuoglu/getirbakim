"use client";
import Image from "next/image";
import Link from "next/link";
import {ManufacturerBadge} from "@/components/manufacturer-badge";
import {useSlideImages} from "@/components/home-slide-images";
import type {HomeProductCardModel} from "@/modules/store/listing-card";

// Only a rendered image is a link (named by its alt); a deferred or missing image is a plain box, never an empty link (#1312, #1313).
// A client view (#1212): the card's markup goes out once as HTML instead of twice (HTML and the RSC payload).
export function HomeProductCardView({model: m}: {model: HomeProductCardModel}) {
  const images = useSlideImages();
  return <article className="home-card">
    {images&&m.image?<Link className="home-card-image" href={m.href}><Image src={m.image} width={180} height={180} alt={m.title} className="home-card-img"/></Link>:<div className="home-card-image">{m.image&&<span className="home-card-img rounded-md bg-muted"/>}</div>}
    <div className="home-card-text">
      {m.brand?<ManufacturerBadge brand={m.brand} logo={images?m.logo:undefined} className="product-card-brand" imageClassName="product-card-brand-logo"/>:<span className="product-card-brand" aria-hidden="true"/>}
      <Link className="home-card-category" href={m.categoryHref}>{m.categoryName}</Link>
      <Link className="home-card-title" href={m.href} title={m.title}>{m.name}</Link>
    </div>
    <div className="home-card-price">{m.note?m.note.href?<Link className="home-card-note home-card-note-link" href={m.note.href}>{m.note.text}</Link>:<span className="home-card-note">{m.note.text}</span>:<><strong className="home-card-amount">{m.amount}</strong>{m.regular!==undefined&&<s className="home-card-regular"><span className="sr-only">Önceki fiyat: </span>{m.regular}</s>}{m.campaignWindow&&<span className="home-card-note block text-xs">Kampanya {m.campaignWindow}</span>}</>}</div>
  </article>;
}
