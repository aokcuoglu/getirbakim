"use client";

import Link from "next/link";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { storeButton } from "@/components/store-button";
import type { useConsentServices } from "@/components/privacy/tag-manager";
import type { CookieConsent as Consent } from "@/lib/cookie-consent";
import { cn } from "@/lib/utils";

export type CookieOptionKey = "necessary" | "analytics" | "marketing";

const optionTexts = {
  necessary: { title: "Gerekli çerezler", text: "Oturum, sepet ve garaj işlevleri için gereklidir. Her zaman aktiftir." },
  analytics: {
    title: "Analiz çerezleri",
    text: "Ziyaret ve alışveriş adımlarını ölçmek için Google Analytics kullanılır. Yalnızca izin verirsen yüklenir.",
    idle: "Site kullanımını anlamaya yardımcı olur. Şu anda çerez kullanan bir analiz hizmeti yok.",
  },
  marketing: {
    title: "Reklam ve kişiselleştirme çerezleri",
    text: (names: string[]) => `Reklamların etkisini ölçmek ve siteyi ziyaret edenlere ürünlerimizi reklamlarda yeniden göstermek için ${names.join(" ve ")} kullanılır. Yalnızca izin verirsen yüklenir.`,
    idle: "Reklamların etkisini ölçmek ve ürünlerimizi reklamlarda yeniden göstermek içindir. Şu anda reklam hizmeti kullanılmıyor.",
  },
};

const focusSettings = (node: HTMLFieldSetElement | null) => node?.focus({ preventScroll: true });

/**
 * The per-category checkboxes (Base UI checkbox).
 */
function CookieSettings({ options, checked, setters }: {
  options: readonly { key: CookieOptionKey; title: string; text: string }[];
  checked: Record<CookieOptionKey, boolean>;
  setters: Record<CookieOptionKey, ((value: boolean) => void) | undefined>;
}) {
  return <fieldset id="cookie-settings" tabIndex={-1} ref={focusSettings} className="m-0 mb-3.5 grid min-w-0 gap-3.5 rounded-[4px] border border-[#dfe4e9] px-4 py-3 outline-none max-[600px]:p-2.5">
    <legend className="px-1.5 text-[13px] font-semibold">Çerez tercihlerinizi ayarlayın</legend>
    {options.map(option => <label key={option.key} className="flex cursor-pointer items-start gap-2.5">
      <Checkbox checked={checked[option.key]} disabled={option.key === "necessary"} onCheckedChange={value => setters[option.key]?.(value === true)}
        className="mt-0.5 size-[17px] min-h-0 rounded-[3px] border-[#767676] bg-white p-0 data-checked:border-primary data-checked:bg-primary data-disabled:opacity-100 data-disabled:data-checked:border-[#c4cdd5] data-disabled:data-checked:bg-[#c4cdd5]" />
      <span><strong className="block text-xs leading-5 font-semibold">{option.title}</strong><small className="block text-xs leading-[19px] text-muted-foreground">{option.text}</small></span>
    </label>)}
  </fieldset>;
}

/**
 * The banner's preferences panel: heading, explanation, the checkboxes and the four buttons. The whole branch is one chunk
 * (Base UI checkbox included), fetched when "Tercihleri ayarla" or the footer's "Çerez tercihleri" is first hovered,
 * focused or clicked (#1017, #1604). It never saves anything itself: `onChoose` is the banner's single save path.
 */
export function CookieSettingsPanel({ consent, services, onChoose, onCancel }: {
  consent: Consent | null;
  services: ReturnType<typeof useConsentServices>;
  onChoose: (analytics: boolean, marketing: boolean) => void;
  onCancel: () => void;
}) {
  const options = [
    { key: "necessary", ...optionTexts.necessary },
    { key: "analytics", title: optionTexts.analytics.title, text: services.analytics ? optionTexts.analytics.text : optionTexts.analytics.idle },
    { key: "marketing", title: optionTexts.marketing.title, text: services.marketing ? optionTexts.marketing.text(services.marketingNames) : optionTexts.marketing.idle },
  ] as const;
  const [analytics, setAnalytics] = useState(consent?.analytics ?? false);
  const [marketing, setMarketing] = useState(consent?.marketing ?? false);
  const checked = { necessary: true, analytics, marketing };
  const setters = { necessary: undefined, analytics: setAnalytics, marketing: setMarketing };

  return <section data-nosnippet="" aria-labelledby="cookie-title" className="fixed inset-x-0 bottom-0 z-90 max-h-[85dvh] pr-[env(safe-area-inset-right)] pl-[env(safe-area-inset-left)] overflow-y-auto overscroll-contain border-t border-[#cbd2d9] bg-white text-foreground shadow-[0_-4px_20px_#212b360d]">
    <div className="mx-auto max-w-[1404px] px-[38px] pt-[18px] pb-[calc(10px+env(safe-area-inset-bottom))] max-[600px]:p-4 max-[600px]:pb-[calc(16px+env(safe-area-inset-bottom))]">
      <h2 id="cookie-title" className="mt-0 mb-[7px] text-base leading-6 font-semibold tracking-normal">Bu web sitesi çerez kullanır</h2>
      <p className="mt-0 mb-3 text-xs leading-[21px] max-[600px]:leading-5">
        Sitemizin çalışması, sepetinizin ve araç tercihlerinizin hatırlanması için gerekli çerezleri kullanıyoruz.
        Analiz ve reklam çerezleri yalnızca izin vermeniz hâlinde etkinleşir; tercihinizi sayfanın altındaki “Çerez tercihleri” bağlantısından değiştirebilirsiniz.{services.anonymousStats && " Çerez kullanmayan anonim ziyaret istatistikleri bu tercihlerden bağımsızdır."}{" "}
        Ayrıntılar için <Link href="/bilgi/cerez-politikasi" prefetch={false} className="text-primary underline underline-offset-2">Çerez politikamızı</Link> inceleyin.
      </p>
      <CookieSettings options={options} checked={checked} setters={setters} />
      <div className="flex flex-wrap gap-2">
        <Button type="button" className={cn(storeButton({ intent: "primary", size: "md" }), "max-[600px]:flex-auto")} onClick={() => onChoose(true, true)}>Tümünü kabul et</Button>
        <Button type="button" className={cn(storeButton({ intent: "outline", size: "md" }), "max-[600px]:flex-auto")} onClick={() => onChoose(analytics, marketing)}>Tercihleri kaydet</Button>
        <Button type="button" className={cn(storeButton({ intent: "outline", size: "md" }), "max-[600px]:flex-auto")} onClick={() => onChoose(false, false)}>Tümünü reddet</Button>
        {consent && <Button type="button" className={cn(storeButton({ intent: "outline", size: "md" }), "max-[600px]:flex-auto")} onClick={onCancel}>Vazgeç</Button>}
      </div>
    </div>
  </section>;
}
