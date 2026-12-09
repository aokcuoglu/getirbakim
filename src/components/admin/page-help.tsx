import type { ReactNode } from "react";
import { CircleHelp } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverHeader, PopoverTitle, PopoverTrigger } from "@/components/ui/popover";

/**
 * The page's operating rules behind a "Nasıl çalışır?" icon next to its title (#1807): the page itself keeps at most
 * one short line, so the rules stay one click away instead of filling the screen. Stock Popover + Button only.
 */
export function PageHelp({ children }: { children: ReactNode }) {
  return <Popover>
    <PopoverTrigger render={<Button variant="ghost" size="icon-sm" aria-label="Nasıl çalışır?" title="Nasıl çalışır?"/>}>
      <CircleHelp data-icon="inline-start"/>
    </PopoverTrigger>
    <PopoverContent align="start" className="w-96 max-w-full">
      <PopoverHeader><PopoverTitle>Nasıl çalışır?</PopoverTitle></PopoverHeader>
      <div className="flex flex-col gap-2 text-sm text-muted-foreground">{children}</div>
    </PopoverContent>
  </Popover>;
}
