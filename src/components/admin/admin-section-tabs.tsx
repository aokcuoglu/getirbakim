"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { adminSectionOf, isAdminTabActive, type AdminNavStatus } from "@/components/admin/admin-routes";
import { ToneIcon } from "@/components/admin/admin-nav";
import { Badge } from "@/components/ui/badge";
import { ScrollArea, ScrollBar } from "@/components/ui/scroll-area";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";

/**
 * The current section's pages as one line tab bar above the page (#1826): the sidebar lists seven sections, the tabs
 * reach their pages. A section of one page has no bar. Counts and supplier dots follow the sidebar's status.
 */
export function AdminSectionTabs({ status }: { status: AdminNavStatus }) {
  const pathname = usePathname();
  const section = adminSectionOf(pathname);
  if (!section || section.tabs.length < 2) return null;
  const current = section.tabs.filter(tab => isAdminTabActive(tab, pathname)).sort((a, b) => b.href.length - a.href.length)[0];
  return <nav aria-label={section.label} className="mb-6 border-b">
    <Tabs value={current?.href ?? null}>
      <ScrollArea>
        <TabsList variant="line" activateOnFocus={false}>
          {section.tabs.map(tab => {
            const count = tab.count ? status[tab.count] : 0, tone = tab.dot ? status[tab.dot] : null;
            return <TabsTrigger key={tab.href} value={tab.href} nativeButton={false}
              render={<Link href={tab.href} aria-current={tab === current ? "page" : undefined}/>}>
              {tab.label}
              {count > 0 && <Badge variant="secondary" className="tabular-nums"><span className="sr-only">Bekleyen: </span>{count}</Badge>}
              {tone && tone !== "success" && <ToneIcon tone={tone}/>}
            </TabsTrigger>;
          })}
        </TabsList>
        <ScrollBar orientation="horizontal"/>
      </ScrollArea>
    </Tabs>
  </nav>;
}
