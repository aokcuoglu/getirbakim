import { Suspense } from "react";
import { AssistantLauncherSlot } from "@/components/assistant/assistant-launcher-slot";
import { SiteHeader } from "@/components/layout/site-header";
import { SiteFooter } from "@/components/site-footer";
import { StoreTags } from "@/components/privacy/store-tags";
import { CookieBanner } from "@/components/privacy/cookie-consent";
import { siteJsonLd } from "@/lib/site";
import { assistantEnabled } from "@/modules/search/assistant";

// Storefront chrome: only storefront routes render the header (category tree, garage, cart) and footer.
export default function StoreLayout({ children }: { children: React.ReactNode }) {
  return <><script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(siteJsonLd).replace(/</g, "\\u003c") }}/><StoreTags><SiteHeader/><main id="main-content" tabIndex={-1}>{children}</main><SiteFooter/>{assistantEnabled() && <Suspense fallback={null}><AssistantLauncherSlot/></Suspense>}<CookieBanner/></StoreTags></>;
}
