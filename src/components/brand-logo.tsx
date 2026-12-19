import { cn } from "@/lib/utils";
import logo from "../../public/brand/logo-light.webp";

/** `className` replaces the default widths (a named class carries its own), it is not merged with them. */
export function BrandLogo({ className }: { className?: string }) {
  // One compact badge + wordmark lockup (2x raster, no tagline) serves the header and the checkout footer.
  // eslint-disable-next-line @next/next/no-img-element
  return <img className={cn("block h-auto", className ?? "w-[158px] max-[600px]:w-[148px] max-[370px]:w-[120px]")} src={logo.src} width="158" height="40" alt="getirbakim" />;
}
