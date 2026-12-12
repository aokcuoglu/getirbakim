"use client";
import { useMemo, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { Check, Droplet, Info } from "lucide-react";
import { PurchaseForm } from "@/components/purchase-form";
import { cn } from "@/lib/utils";
import { gradeNotes, gradeTitles, oilUsage, oilUsages, type OilUsage } from "@/modules/store/oil-guide";
import type { OilGuideData, OilLine } from "@/modules/store/oil-guide.server";

const money = (kurus: number) => new Intl.NumberFormat("tr-TR", { style: "currency", currency: "TRY", maximumFractionDigits: 0 }).format(kurus / 100);
const litreText = (litres: number | null) => litres === null ? "Tek boy" : `${litres.toLocaleString("tr-TR", { maximumFractionDigits: 1 })} L`;
const chip = "inline-flex min-h-10 cursor-pointer items-center gap-1.5 rounded-full px-4 text-sm font-semibold transition-colors";

/** The guide's table: pick a grade, narrow by usage, then each brand's lines with their pack sizes and the cart. */
export function OilGuide({ data }: { data: OilGuideData }) {
  const recommended = data.vehicle?.grades.find(grade => data.grades.some(item => item.grade === grade));
  const [grade, setGrade] = useState(recommended ?? (data.grades.some(item => item.grade === "5W-30") ? "5W-30" : data.grades[0]?.grade ?? ""));
  // What the vehicle tells: its grade, and the usage its ACEA classes read as when some orderable line has it.
  const knownUsage = data.vehicle?.acea.length && recommended ? oilUsage(data.vehicle.acea, data.vehicle.grades) : null;
  const usageKnown = knownUsage !== null && data.lines.some(line => line.grades.includes(recommended as string) && line.usage === knownUsage && line.packs.some(pack => pack.available));
  const [usage, setUsage] = useState<OilUsage | "all">(usageKnown ? knownUsage as OilUsage : "all");
  // Steps the vehicle answered fold into one line; "Değiştir" opens them again.
  const [gradeOpen, setGradeOpen] = useState(!recommended);
  const [usageOpen, setUsageOpen] = useState(!usageKnown);
  // Lines with no orderable pack (no price yet) wait behind a toggle, so the table shows what can be bought.
  const [showAll, setShowAll] = useState(false);
  const orderable = (line: OilLine) => line.packs.some(pack => pack.available);
  const gradeLines = useMemo(() => data.lines.filter(line => line.grades.includes(grade)), [data.lines, grade]);
  const forGrade = showAll ? gradeLines : gradeLines.filter(orderable);
  const hidden = gradeLines.length - gradeLines.filter(orderable).length;
  const usages = oilUsages.filter(item => forGrade.some(line => line.usage === item.key));
  const shown = usage === "all" ? forGrade : forGrade.filter(line => line.usage === usage);
  const brands = useMemo(() => {
    const groups = new Map<string, OilLine[]>();
    for (const line of shown) groups.set(line.brand, [...groups.get(line.brand) ?? [], line]);
    return [...groups];
  }, [shown]);
  const usageNote = usage === "all" ? null : oilUsages.find(item => item.key === usage)?.note;
  // The brand whose lines open below its card; a brand the current grade and usage no longer have closes.
  const [brand, setBrand] = useState<string | null>(null);
  const chosen = brands.find(([name]) => name === brand) ?? null;
  // Choosing a brand brings its lines into view under the cards.
  function pickBrand(name: string | null) {
    setBrand(name);
    if (name) requestAnimationFrame(() => document.getElementById("oil-brand-detail")?.scrollIntoView({ behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth", block: "start" }));
  }
  // Grades with something to show: described ones as choice cards, the rest as small pills for those who know their grade.
  const countFor = (value: string) => data.lines.filter(line => line.grades.includes(value) && (showAll || orderable(line))).length;
  const listed = data.grades.map(item => ({ grade: item.grade, count: countFor(item.grade) })).filter(item => item.count > 0 || item.grade === grade);
  const cards = listed.filter(item => gradeTitles[item.grade]);
  const others = listed.filter(item => !gradeTitles[item.grade]);
  function choose(value: string) { setGrade(value); setUsage("all"); setUsageOpen(true); }

  return <div className="flex flex-col gap-8">
    {gradeOpen ? <section aria-labelledby="oil-grade-title" className="rounded-2xl border border-border bg-white p-6 max-md:p-4">
      <h2 id="oil-grade-title" className="m-0 text-lg font-bold">2. Motorunu en iyi anlatanı seç</h2>
      <p className="mt-1 mb-4 text-[13px] text-muted-foreground">{data.vehicle?.grades.length ? "Aracına önerilen kalınlık seçili geldi. İstersen başka bir seçeneğe geçebilirsin." : "Aracını seçmediysen motorunu en iyi anlatan seçeneği işaretle. Altındaki kod yağın kalınlığıdır; kullanım kılavuzunda ya da yağ kapağında da yazar."}</p>
      <div className="grid grid-cols-2 gap-3 max-md:grid-cols-1" role="radiogroup" aria-label="Motor tipi ve yağ kalınlığı">
        {cards.map(item => <button key={item.grade} type="button" role="radio" aria-checked={item.grade === grade} onClick={() => choose(item.grade)}
          className={cn("relative flex cursor-pointer flex-col items-start gap-1 rounded-xl p-4 text-left transition-colors", item.grade === grade ? "bg-accent ring-2 ring-primary" : "bg-muted/60 hover:bg-accent")}>
          {item.grade === grade && <span className="absolute top-3 right-3 grid size-6 place-items-center rounded-full bg-primary text-primary-foreground"><Check size={14} aria-hidden="true" /></span>}
          <strong className="pr-8 text-[15px] leading-5">{gradeTitles[item.grade]}</strong>
          <span className="text-[13px] leading-5 text-muted-foreground">{gradeNotes[item.grade]}</span>
          <span className="mt-1.5 flex flex-wrap items-center gap-1.5">
            <span className="rounded-full bg-white px-2.5 py-0.5 text-xs font-bold">{item.grade}</span>
            {data.vehicle?.grades.includes(item.grade) && <span className="rounded-full bg-primary px-2.5 py-0.5 text-xs font-bold text-primary-foreground">Aracına önerilen</span>}
            <span className="text-xs text-muted-foreground">{item.count} ürün</span>
          </span>
        </button>)}
      </div>
      {others.length > 0 && <div className="mt-4">
        <p className="mt-0 mb-2 text-[13px] text-muted-foreground">Kalınlığı biliyorsan diğer seçenekler:</p>
        <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Diğer yağ kalınlıkları">
          {others.map(item => <button key={item.grade} type="button" role="radio" aria-checked={item.grade === grade} onClick={() => choose(item.grade)}
            className={cn("inline-flex min-h-9 cursor-pointer items-center gap-1.5 rounded-full px-3.5 text-[13px] font-semibold transition-colors", item.grade === grade ? "bg-primary text-primary-foreground" : "bg-muted text-foreground hover:bg-accent")}>
            {/^\d+$/.test(item.grade) ? `SAE ${item.grade}` : item.grade}<span className={cn("text-xs font-medium", item.grade === grade ? "text-primary-foreground/70" : "text-muted-foreground")}>{item.count}</span>
          </button>)}
        </div>
      </div>}
    </section> : <Folded step="2. Motor tipi" title={gradeTitles[grade] ?? (/^\d+$/.test(grade) ? `SAE ${grade}` : grade)} tag={grade} note={data.vehicle?.estimated ? "Aracının modeline göre seçildi" : "Aracına göre seçildi"} onOpen={() => setGradeOpen(true)} />}

    {usageOpen ? usages.length > 1 && <section aria-labelledby="oil-usage-title" className="rounded-2xl border border-border bg-white p-6 max-md:p-4">
      <h2 id="oil-usage-title" className="m-0 text-lg font-bold">3. Kullanımı seç</h2>
      <p className="mt-1 mb-4 text-[13px] text-muted-foreground">Yağın sınıfı (ACEA) motor tipine göre değişir. Emin değilsen tümünü gör.</p>
      <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Kullanım">
        {[{ key: "all" as const, label: "Tümü" }, ...usages].map(item => <button key={item.key} type="button" role="radio" aria-checked={item.key === usage} onClick={() => setUsage(item.key)}
          className={cn(chip, item.key === usage ? "bg-primary text-primary-foreground" : "bg-muted text-foreground hover:bg-accent")}>
          {item.label}<span className={cn("text-xs font-medium", item.key === usage ? "text-primary-foreground/70" : "text-muted-foreground")}>{item.key === "all" ? forGrade.length : forGrade.filter(line => line.usage === item.key).length}</span>
        </button>)}
      </div>
      {usageNote && <p className="mt-4 mb-0 flex items-start gap-2 rounded-xl bg-tint px-4 py-3 text-sm"><Info size={18} className="mt-0.5 shrink-0 text-primary" aria-hidden="true" />{usageNote}</p>}
    </section> : <Folded step="3. Kullanım" title={oilUsages.find(item => item.key === usage)?.label ?? "Tümü"} tag={data.vehicle?.acea.length ? `ACEA ${data.vehicle.acea.join(", ")}` : undefined} note="Aracının yağ sınıfına göre seçildi" onOpen={() => setUsageOpen(true)} />}

    <section aria-labelledby="oil-results-title" className="rounded-2xl border border-border bg-white p-6 max-md:p-4">
      <h2 id="oil-results-title" className="m-0 text-lg font-bold">4. Markanı seç <span className="font-medium text-muted-foreground">· {brands.length} marka, {shown.length} ürün</span></h2>
      <p className="mt-1 mb-4 text-[13px] text-muted-foreground">Bir markaya dokun; o markanın bu seçime uyan yağları ve litre seçenekleri altta açılır.</p>
      {hidden > 0 && <label className="mb-4 flex w-fit cursor-pointer items-center gap-2 text-[13px] text-muted-foreground"><input type="checkbox" checked={showAll} onChange={event => setShowAll(event.target.checked)} className="size-4 accent-primary" />Fiyatı henüz olmayan {hidden} ürünü de göster</label>}
      {!brands.length ? <p className="m-0 rounded-xl bg-tint p-6 text-center text-sm text-muted-foreground">Bu seçim için ürün yok. Başka bir seçenek ya da kullanım dene.</p>
        : <ul className="m-0 grid list-none grid-cols-4 gap-3 p-0 max-[900px]:grid-cols-3 max-md:grid-cols-2" role="radiogroup" aria-label="Marka">
          {brands.map(([name, lines]) => {
            const from = lines.flatMap(line => line.packs).filter(pack => pack.available && pack.kurus !== null).reduce<number | null>((low, pack) => low === null || (pack.kurus as number) < low ? pack.kurus : low, null);
            const active = name === brand;
            return <li key={name}><button type="button" role="radio" aria-checked={active} onClick={() => pickBrand(active ? null : name)}
              className={cn("relative flex h-full w-full cursor-pointer flex-col items-center gap-2 rounded-xl px-3 pt-5 pb-4 text-center transition-colors", active ? "bg-accent ring-2 ring-primary" : "bg-muted/60 hover:bg-accent")}>
              {active && <span className="absolute top-2.5 right-2.5 grid size-6 place-items-center rounded-full bg-primary text-primary-foreground"><Check size={14} aria-hidden="true" /></span>}
              <span className="grid h-10 w-full place-items-center">{lines[0].logo ? <Image src={lines[0].logo.src} width={lines[0].logo.width} height={lines[0].logo.height} alt="" className="h-auto max-h-10 w-auto max-w-[120px] object-contain" unoptimized /> : <span className="text-base font-bold">{name}</span>}</span>
              <span className="text-[13px] font-semibold">{name}</span>
              <span className="text-xs text-muted-foreground">{lines.length} ürün{from !== null && ` · ${money(from)}'den`}</span>
            </button></li>;
          })}
        </ul>}
    </section>
    {chosen && <section aria-labelledby="oil-brand-title" className="scroll-mt-28 rounded-2xl border border-border bg-white" id="oil-brand-detail">
      <header className="flex items-center gap-3 border-b border-border px-5 py-3">
        {chosen[1][0].logo ? <Image src={chosen[1][0].logo.src} width={chosen[1][0].logo.width} height={chosen[1][0].logo.height} alt="" className="h-7 w-auto max-w-[110px] object-contain" unoptimized /> : null}
        <h3 id="oil-brand-title" className="m-0 text-base font-bold">{chosen[0]} <span className="font-medium text-muted-foreground">· {chosen[1].length} ürün · litreni seç ve sepete ekle</span></h3>
      </header>
      <ul className="m-0 grid list-none grid-cols-1 p-0 min-[900px]:grid-cols-2">
        {chosen[1].map(line => <li key={line.key} className="border-border not-last:border-b min-[900px]:odd:border-r min-[900px]:[&:nth-last-child(2):nth-child(odd)]:border-b-0"><OilLineRow line={line} capacityMax={data.vehicle?.capacityMax ?? null} /></li>)}
      </ul>
    </section>}
    <p className="m-0 text-xs leading-5 text-muted-foreground">Bu sayfa genel bir yol göstericidir. Kalınlık ve sınıf kadar üreticinin onayı da önemlidir (ör. VW 504.00, MB 229.51); ürün sayfasındaki onayları aracının kullanım kılavuzuyla karşılaştır.</p>
  </div>;
}

function OilLineRow({ line, capacityMax }: { line: OilLine; capacityMax: number | null }) {
  // The pack that covers the vehicle's capacity on its own, else the largest.
  const enough = capacityMax === null ? null : line.packs.find(pack => pack.litres !== null && pack.litres >= capacityMax) ?? null;
  const [packId, setPackId] = useState((enough ?? line.packs[line.packs.length - 1]).id);
  const pack = line.packs.find(item => item.id === packId) ?? line.packs[0];
  const usage = oilUsages.find(item => item.key === line.usage);
  return <div className="flex gap-4 p-5 max-md:p-4">
    <Link href={pack.href} className="grid size-24 shrink-0 place-items-center rounded-xl bg-white" aria-hidden="true" tabIndex={-1}>
      {line.image ? <Image src={line.image} width={96} height={96} alt="" className="h-auto max-h-24 w-auto object-contain" /> : <Droplet size={28} className="text-muted-foreground" />}
    </Link>
    <div className="flex min-w-0 flex-1 flex-col gap-2">
      <Link href={pack.href} className="text-[15px] leading-5 font-semibold text-foreground hover:text-primary">{line.name}</Link>
      <div className="flex flex-wrap gap-1.5">
        {usage && line.usage !== "general" && <span className="rounded-full bg-accent px-2.5 py-0.5 text-xs font-semibold text-accent-foreground">{usage.label}</span>}
        {line.acea.slice(0, 3).map(value => <span key={value} className="rounded-full bg-muted px-2.5 py-0.5 text-xs font-medium">ACEA {value}</span>)}
      </div>
      <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label={`${line.name} ambalaj`}>
        {line.packs.map(item => <button key={item.id} type="button" role="radio" aria-checked={item.id === pack.id} onClick={() => setPackId(item.id)}
          className={cn("inline-flex min-h-9 cursor-pointer items-center gap-1 rounded-lg border px-3 text-[13px] font-semibold transition-colors", item.id === pack.id ? "border-primary bg-accent text-primary" : "border-border bg-white hover:border-primary")}>
          {litreText(item.litres)}{enough?.id === item.id && <Check size={14} aria-label="aracına yeterli" />}
        </button>)}
      </div>
      {enough && <p className="m-0 text-xs text-muted-foreground">{litreText(enough.litres)} ambalaj tek başına aracına yeterli.</p>}
      <div className="mt-1 flex flex-wrap items-center justify-between gap-3">
        <strong className={cn("text-lg font-extrabold tabular-nums", !pack.hasPrice && "text-sm font-medium text-muted-foreground")}>{pack.price}</strong>
        <div className="w-[220px] max-w-full [&_.buy-form]:mb-0 [&_.buy-quantity]:hidden [&_.buy-button]:rounded-lg">
          <PurchaseForm key={pack.id} productId={pack.purchaseId} name={pack.name} available={pack.available} maxQuantity={pack.maxQuantity} href={pack.href} />
        </div>
      </div>
    </div>
  </div>;
}

/** A step the vehicle answered, folded to one line with its answer; "Değiştir" opens it. */
function Folded({ step, title, tag, note, onOpen }: { step: string; title: string; tag?: string; note: string; onOpen: () => void }) {
  return <section className="gb-step-forward flex items-center gap-4 rounded-2xl border border-border bg-white px-6 py-4 max-md:px-4">
    <span className="grid size-8 shrink-0 place-items-center rounded-full bg-primary text-primary-foreground"><Check size={16} aria-hidden="true" /></span>
    <div className="min-w-0 flex-1">
      <p className="m-0 text-xs font-semibold text-muted-foreground">{step} · {note}</p>
      <p className="m-0 flex flex-wrap items-center gap-2 text-[15px] font-semibold">{title}{tag && <span className="rounded-full bg-muted px-2.5 py-0.5 text-xs font-bold">{tag}</span>}</p>
    </div>
    <button type="button" onClick={onOpen} className="min-h-10 shrink-0 cursor-pointer rounded-full bg-muted px-4 text-[13px] font-semibold hover:bg-accent">Değiştir</button>
  </section>;
}
