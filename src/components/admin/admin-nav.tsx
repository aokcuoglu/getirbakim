"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { CircleAlert, CircleCheck, CircleDashed, ChevronsUpDown, ExternalLink, LogOut, Moon, Sun, TriangleAlert } from "lucide-react";
import { logout } from "@/modules/auth/actions";
import { ADMIN_THEME_KEY } from "@/components/admin/admin-theme";
import { adminNav, adminSectionOf, sectionCount, sectionTone, type AdminNavStatus } from "@/components/admin/admin-routes";
import { currentAppVersion } from "@/lib/app-version";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { DropdownMenu, DropdownMenuContent, DropdownMenuGroup, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import {
  Sidebar, SidebarContent, SidebarFooter, SidebarGroup, SidebarHeader, SidebarMenu,
  SidebarMenuBadge, SidebarMenuButton, SidebarMenuItem, SidebarRail, useSidebar,
} from "@/components/ui/sidebar";

export type { AdminNavStatus };
const dotIcons = { success: CircleCheck, warning: TriangleAlert, danger: CircleAlert, neutral: CircleDashed };
const dotLabels = { success: "veriler güncel", warning: "açık sorun var", danger: "veriler güncel değil", neutral: "veri yok" };
const dotColors = { success: "text-success", warning: "text-warning", danger: "text-destructive", neutral: "text-muted-foreground" };

export { ToneIcon };

export function AdminSidebar({ status, account }: { status: AdminNavStatus; account: { name: string; email: string } }) {
  const pathname = usePathname();
  const { isMobile, setOpenMobile, state } = useSidebar();
  const collapsed = state === "collapsed" && !isMobile;
  const initials = account.name.split(/\s+/).filter(Boolean).slice(0, 2).map(part => part[0]?.toLocaleUpperCase("tr")).join("") || "Y";
  return <Sidebar collapsible="icon">
    <SidebarHeader>
      <SidebarMenu><SidebarMenuItem>
        <SidebarMenuButton size="lg" render={<Link href="/yonetim"/>} tooltip="Genel bakış">
          <div className="flex aspect-square size-8 items-center justify-center rounded-lg bg-sidebar-primary text-sidebar-primary-foreground">g</div>{/* admin-ui-lint-ignore: logo tile of the stock shadcn sidebar block (sidebar-07), kept as the registry ships it */}
          <div className="grid flex-1 text-left text-sm leading-tight"><span className="truncate font-medium">getirbakim</span><span className="truncate text-xs">Yönetim paneli</span></div>
        </SidebarMenuButton>
      </SidebarMenuItem></SidebarMenu>
    </SidebarHeader>
    <SidebarContent>
      <SidebarGroup>
        <SidebarMenu>{adminNav.map(section => {
          const href = section.tabs[0].href, current = adminSectionOf(pathname) === section;
          const count = sectionCount(section, status), tone = sectionTone(section, status);
          return <SidebarMenuItem key={href}>
            <SidebarMenuButton isActive={current} tooltip={section.label} onClick={() => isMobile && setOpenMobile(false)}
              render={<Link href={href} aria-current={current ? "page" : undefined}/>}>
              <section.icon aria-hidden="true"/><span>{section.label}</span>
            </SidebarMenuButton>
            {count > 0 && <SidebarMenuBadge><span className="sr-only">Bekleyen: </span>{count}</SidebarMenuBadge>}
            {tone && tone !== "success" && <SidebarMenuBadge><ToneIcon tone={tone}/></SidebarMenuBadge>}
          </SidebarMenuItem>;
        })}</SidebarMenu>
      </SidebarGroup>
    </SidebarContent>
    <SidebarFooter>
      <SidebarMenu>
        <SidebarMenuItem>
          <SidebarMenuButton tooltip="Mağazayı aç" render={<Link href="/" target="_blank"/>}><ExternalLink aria-hidden="true"/><span>Mağazayı aç</span></SidebarMenuButton>
        </SidebarMenuItem>
        <SidebarMenuItem>
          <DropdownMenu>
            <DropdownMenuTrigger render={<SidebarMenuButton size="lg" className="data-popup-open:bg-sidebar-accent data-popup-open:text-sidebar-accent-foreground"/>}>
              <Avatar className="size-8 rounded-lg"><AvatarFallback className="rounded-lg">{initials}</AvatarFallback></Avatar>{/* admin-ui-lint-ignore: NavUser avatar of the stock shadcn sidebar block (sidebar-07), kept as the registry ships it */}
              <div className="grid flex-1 text-left text-sm leading-tight"><span className="truncate font-medium">{account.name}</span><span className="truncate text-xs">{account.email}</span></div>
              <ChevronsUpDown className="ml-auto size-4" aria-hidden="true"/>
            </DropdownMenuTrigger>
            <DropdownMenuContent side={isMobile ? "bottom" : "right"} align="end" className="min-w-56">
              <DropdownMenuGroup><DropdownMenuLabel className="truncate">{account.email}</DropdownMenuLabel></DropdownMenuGroup>
              <DropdownMenuSeparator/>
              <ThemeItem/>
              <DropdownMenuSeparator/>
              <DropdownMenuItem onClick={() => { void logout(); }}><LogOut aria-hidden="true"/>Çıkış yap</DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </SidebarMenuItem>
      </SidebarMenu>
      {!collapsed && <p className="truncate px-2 text-xs text-muted-foreground tabular-nums" title="Uygulama sürümü"><span className="sr-only">Uygulama sürümü: </span>{currentAppVersion.label}</p>}
    </SidebarFooter>
    <SidebarRail/>
  </Sidebar>;
}

function ToneIcon({ tone }: { tone: keyof typeof dotIcons }) {
  const Icon = dotIcons[tone];
  return <Icon className={`size-3.5 ${dotColors[tone]}`} role="img" aria-label={dotLabels[tone]}/>;
}

/** Light/dark switch for the workspace only; the storefront has no dark theme. */
function ThemeItem() {
  const toggle = () => {
    const dark = document.documentElement.classList.toggle("dark");
    try { localStorage.setItem(ADMIN_THEME_KEY, dark ? "dark" : "light"); } catch {}
  };
  return <DropdownMenuItem onClick={toggle} closeOnClick={false}>
    <Sun className="dark:hidden" aria-hidden="true"/><Moon className="hidden dark:block" aria-hidden="true"/>
    <span className="dark:hidden">Koyu temaya geç</span><span className="hidden dark:inline">Açık temaya geç</span>
  </DropdownMenuItem>;
}
