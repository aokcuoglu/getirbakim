"use client";

import { useEffect, useId, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Hash, Package, Search } from "lucide-react";
import { searchTooShort } from "@/modules/search/min-length";
import type { SearchSuggestions } from "@/modules/store/search-suggestions";
import { LazySelect } from "@/components/site/lazy-select";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { storeButton } from "@/components/store-button";
import { catalogPath, searchPath } from "@/modules/seo/paths";
import { clearRecentSearches, readRecentSearches, saveRecentSearch, type RecentSearch } from "./recent-searches";

type SearchBoxProps = {
  variant?: "header" | "hero" | "catalog";
  defaultQuery?: string;
  defaultMode?: "all" | "code";
  className?: string;
};

const variants = {
  // The header row: hidden on checkout; on phones its own full-width row, the mode selector an icon beside its chevron (#1089).
  // The phone form is 56px tall, so the selector, input and submit button are 44px inside it; the submit keeps its drawn size from 601px up with a 44px hit area (tap-44, #1181).
  header: {
    // The header row (#home-hero): the hero's pill in a smaller size, the mode a soft pill and a round blue search button inside.
    form: "h-12 min-h-12 min-w-[220px] flex-1 gap-1 overflow-hidden rounded-full border-input p-1 -mr-2 max-[600px]:h-14 max-[600px]:min-h-14 max-[850.98px]:mr-0 max-[850.98px]:min-w-0 max-[600px]:order-3 max-[600px]:w-full max-[600px]:flex-[0_0_100%] group-data-[route=checkout]/route:hidden",
    select: "w-[164px] min-w-[164px] min-[851px]:max-[1100px]:w-[156px] min-[851px]:max-[1100px]:min-w-[156px] min-[600px]:max-[850.98px]:w-[84px] max-[600px]:w-[52px] max-[600px]:min-w-[52px]",
    trigger: "min-h-10 max-[600px]:min-h-11 rounded-full border-r-0 bg-muted py-2 pr-8 pl-4 font-medium hover:bg-accent min-[600px]:max-[850.98px]:min-w-0 min-[600px]:max-[850.98px]:pr-7 min-[600px]:max-[850.98px]:pl-3 max-[600px]:pr-0 max-[600px]:pl-2",
    input: "h-10 px-2.5 max-[600px]:h-11 max-[600px]:placeholder:text-[13px] max-[370px]:px-2",
    // A quiet text button: no pill, the word "Ara" in the muted colour, blue on hover.
    button: "h-10 max-[600px]:h-11 rounded-full bg-transparent px-4 text-sm font-semibold text-muted-foreground hover:bg-muted hover:text-primary max-[600px]:px-3",
  },
  // The home hero (#home-hero): a white pill on the blue band, the mode a soft pill inside it, a labelled round search button.
  hero: {
    form: "min-h-16 gap-2 rounded-full border-transparent p-2 shadow-[0_16px_48px_#0a1a5c4d] max-[600px]:min-h-[52px] max-[600px]:gap-1 max-[600px]:p-1.5 focus-within:border-transparent focus-within:ring-4 focus-within:ring-white/35",
    select: "w-[176px] min-w-[176px] max-[600px]:w-[120px] max-[600px]:min-w-[120px]",
    trigger: "min-h-12 rounded-full border-r-0 bg-muted pr-9 pl-5 font-medium hover:bg-accent max-[600px]:min-h-10 max-[600px]:py-2 max-[600px]:pr-7 max-[600px]:pl-3 max-[600px]:text-[13px]",
    input: "h-12 px-2 text-base placeholder:text-base max-[600px]:h-10 max-[600px]:text-[15px] max-[600px]:placeholder:text-sm",
    button: "flex h-12 items-center justify-center gap-2 rounded-full bg-primary px-6 font-semibold text-white shadow-cta hover:bg-brand-strong max-[600px]:size-10 max-[600px]:basis-10 max-[600px]:gap-0 max-[600px]:px-0",
  },
  catalog: {
    form: "rounded-full border-border p-1.5",
    select: "w-[164px] min-w-[164px]",
    trigger: "min-h-[38px] rounded-l-full bg-transparent pl-3.5",
    input: "h-[38px] px-4",
    button: "h-[38px] basis-[38px] rounded-full bg-brand text-white hover:bg-brand-strong",
  },
};

// Type-ahead answers for what is typed now; older answers are dropped while the next one loads.
function useSuggestions(query: string, mode: "all" | "code") {
  const [result, setResult] = useState<{ key: string; data: SearchSuggestions } | null>(null);
  const key = `${mode}:${query.trim()}`;
  const active = !searchTooShort(query);
  useEffect(() => {
    if (!active) return;
    const controller = new AbortController();
    const timer = setTimeout(() => {
      fetch(`/api/search/suggest?${new URLSearchParams({ q: query.trim(), searchBy: mode })}`, { signal: controller.signal })
        .then(response => response.ok ? response.json() : null)
        .then((data: SearchSuggestions | null) => { if (data) setResult({ key, data }); })
        .catch(() => {});
    }, 200);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [active, key, mode, query]);
  return active && result?.key === key ? result.data : null;
}

export function SearchBox({ variant = "header", defaultQuery = "", defaultMode = "all", className }: SearchBoxProps) {
  const [mode, setMode] = useState(defaultMode);
  const [query, setQuery] = useState(defaultQuery);
  // The hero's long prompt does not fit beside the mode pill on phones: a short one there, set after mount (the server renders the long one).
  const [narrow, setNarrow] = useState(false);
  useEffect(() => {
    if (variant !== "hero") return;
    const media = matchMedia("(max-width: 600px)");
    const update = () => setNarrow(media.matches);
    update(); media.addEventListener("change", update);
    return () => media.removeEventListener("change", update);
  }, [variant]);
  const [open, setOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(-1);
  const form = useRef<HTMLFormElement>(null);
  const router = useRouter();
  const listId = useId();
  const v = variants[variant];
  const suggestions = useSuggestions(query, mode);
  const [recent, setRecent] = useState<RecentSearch[]>([]);
  // A new answer (the kit row may appear or go) shifts the options: the highlight starts over.
  const [answered, setAnswered] = useState(suggestions);
  if (answered !== suggestions) { setAnswered(suggestions); setActiveIndex(-1); }
  const showRecent = variant === "header" && query.trim() === "" && recent.length > 0;
  const options = showRecent ? recent.map(({ q, mode: recentMode }) => ({ href: searchPath({ q, searchBy: recentMode === "code" ? "code" : undefined }), label: q, detail: recentMode === "code" ? "Kod araması" : "" })) : suggestions ? [
    ...(suggestions.kit ? [{ href: suggestions.kit.href, label: "Bakım setini aracına göre kur", detail: "Bakım Robotu" }] : []),
    ...(suggestions.vehicles ?? []).map(item => ({ href: item.href, label: item.name, detail: "Araç modeli" })),
    ...suggestions.categories.map(item => ({ href: item.href, label: item.name, detail: "Kategori" })),
    ...suggestions.products.map(item => ({ href: item.href, label: item.name, detail: item.detail })),
  ] : [];
  const expanded = open && options.length > 0;
  function forgetRecent() { clearRecentSearches(); setRecent([]); }
  const go = (href: string) => { setOpen(false); router.push(href); };
  function onKeyDown(event: React.KeyboardEvent<HTMLInputElement>) {
    if (event.key === "Escape") { setOpen(false); setActiveIndex(-1); return; }
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      if (!options.length) return;
      event.preventDefault(); setOpen(true);
      setActiveIndex(index => event.key === "ArrowDown" ? (index + 1) % options.length : (index <= 0 ? options.length : index) - 1);
    }
    if (event.key === "Enter" && expanded && activeIndex >= 0) { event.preventDefault(); go(options[activeIndex].href); }
  }
  const notice = suggestions?.vehicleScope ? `“${suggestions.vehicleScope.vehicleText}” için “${suggestions.vehicleScope.productText}”`
    : suggestions?.correctedQuery ? `“${suggestions.correctedQuery}” için öneriler` : null;
  return (
    <form ref={form} action={catalogPath} role="search" aria-label={variant === "header" ? "Site genelinde parça ara" : "Katalogda parça ara"}
      onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false); }}
      onSubmit={() => { setOpen(false); saveRecentSearch(query, mode); }}
      className={cn("relative flex min-w-0 items-center gap-0 border bg-white text-sm leading-5 transition-[border-color,box-shadow] duration-150 focus-within:border-ring focus-within:ring-3 focus-within:ring-ring/50", v.form, className)}>
      <LazySelect name="searchBy" label="Arama türü" tabletShort={variant === "header"} value={mode} className={cn("shrink-0", v.select)}
        triggerClassName={cn("border-0 border-r border-border text-sm hover:border-border hover:bg-muted max-[600px]:text-sm", v.trigger)}
        contentClassName="min-w-[200px]"
        options={[
          { value: "all", label: "Ürün veya marka", shortLabel: "Ürün/marka", tinyLabel: "Ürün", icon: <Package size={16} aria-hidden="true" /> },
          { value: "code", label: "Ürün / OEM kodu", shortLabel: "OEM/kod", tinyLabel: "OEM", icon: <Hash size={16} aria-hidden="true" /> },
        ]}
        onChange={value => setMode(value === "code" ? "code" : "all")} />
      <input type="search" name="q" aria-label="Ürün, marka veya OEM koduyla ara" autoComplete="off"
        role="combobox" aria-autocomplete="list" aria-expanded={expanded} aria-controls={listId}
        aria-activedescendant={expanded && activeIndex >= 0 ? `${listId}-${activeIndex}` : undefined}
        placeholder={variant === "header" ? (mode === "code" ? "Ürün kodu veya OEM no" : "Parça veya marka ara") : narrow ? (mode === "code" ? "OEM veya ürün kodu" : "Parça veya marka ara") : (mode === "code" ? "Ürün kodu veya OEM numarası" : "Hangi parçayı arıyorsun?")}
        value={query} onChange={event => { setQuery(event.target.value); setOpen(true); setActiveIndex(-1); }}
        onFocus={() => { setRecent(readRecentSearches()); setOpen(true); }} onKeyDown={onKeyDown} minLength={2} maxLength={120}
        className={cn("w-0 min-w-0 flex-1 rounded-none border-0 bg-transparent text-sm leading-[22px] text-foreground outline-none placeholder:text-sm placeholder:text-muted-foreground focus:border-0 focus:shadow-none focus:outline-none focus-visible:outline-none", v.input)} />
      <button type="submit" aria-label="Parça ara" className={cn("tap-44 grid min-h-0 shrink-0 place-items-center border-0 p-0", v.button)}>{variant === "header" ? "Ara" : <><Search size={20} aria-hidden="true" />{variant === "hero" && <span className="max-[600px]:hidden">Ara</span>}</>}</button>
      {expanded && <div className="absolute top-[calc(100%+6px)] right-0 left-0 z-50 overflow-hidden rounded-md border border-border bg-white text-left text-foreground shadow-[0_8px_24px_#212b361f]"
        // Keep focus in the input while choosing with the mouse, so blur does not close the list first.
        onMouseDown={event => event.preventDefault()}>
        {showRecent && <div className="flex items-center justify-between gap-3 border-b border-border px-3.5 py-1 text-xs text-muted-foreground"><span>Son aramalar</span><Button type="button" variant="link" aria-label="Son aramaları temizle" onClick={forgetRecent} className={cn(storeButton({intent:"link",size:"md"}),"px-0")}>Temizle</Button></div>}
        {!showRecent && notice && <p className="m-0 border-b border-border px-3.5 py-2 text-xs text-muted-foreground">{notice}</p>}
        <ul id={listId} role="listbox" aria-label={showRecent ? "Son aramalar" : "Arama önerileri"} className="m-0 max-h-[min(420px,60vh)] list-none overflow-y-auto p-1">
          {options.map((option, index) => <li key={option.href} id={`${listId}-${index}`} role="option" aria-selected={index === activeIndex}
            onMouseEnter={() => setActiveIndex(index)} onClick={() => go(option.href)}
            className={cn("flex cursor-pointer items-baseline justify-between gap-3 rounded px-2.5 py-2 text-sm leading-5 max-[600px]:min-h-11 max-[600px]:flex-col max-[600px]:justify-center max-[600px]:gap-0", index === activeIndex && "bg-accent text-brand")}>
            <span className="min-w-0 max-w-full truncate">{option.label}</span><small className="shrink-0 text-xs text-muted-foreground">{option.detail}</small>
          </li>)}
        </ul>
        {!showRecent && <div className="border-t border-border p-1"><Button type="button" variant="secondary" onClick={() => { setOpen(false); form.current?.requestSubmit(); }}
          className={cn(storeButton({intent:"secondary",size:"md"}),"w-full justify-start text-left whitespace-normal")}>“{query.trim()}” için tüm sonuçlar</Button></div>}
      </div>}
    </form>
  );
}
