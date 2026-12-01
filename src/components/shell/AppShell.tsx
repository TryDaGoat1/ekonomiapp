"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Plus } from "lucide-react";
import type { ReactNode } from "react";
import { cn } from "@/components/ui/cn";
import { NAV } from "./nav";

function isActive(pathname: string, href: string) {
  return href === "/" ? pathname === "/" : pathname.startsWith(href);
}

/**
 * Appens ram. Dator: smal vänsterspalt. Mobil: bottenfält med fyra sidor
 * och en central knapp för att lägga till.
 */
export function AppShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const mobileItems = NAV.filter((n) => n.mobile);

  return (
    <div className="min-h-dvh md:grid md:grid-cols-[220px_1fr]">
      <aside className="sticky top-0 hidden h-dvh flex-col border-r border-line px-3 py-5 md:flex">
        <Link href="/" className="px-3 pb-6 text-sm font-semibold tracking-tight text-ink">
          Ekonomi
        </Link>
        <nav aria-label="Huvudmeny" className="flex flex-col gap-0.5">
          {NAV.map(({ href, label, icon: Icon }) => {
            const active = isActive(pathname, href);
            return (
              <Link
                key={href}
                href={href}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "flex h-9 items-center gap-3 rounded-sm px-3 text-sm transition-colors duration-150",
                  active ? "bg-surface-2 text-ink font-medium" : "text-ink-2 hover:text-ink",
                )}
              >
                <Icon aria-hidden size={16} strokeWidth={1.5} />
                {label}
              </Link>
            );
          })}
        </nav>
        <div className="mt-auto flex flex-col gap-0.5 border-t border-line pt-3">
          <Link href="/design" className="flex h-9 items-center px-3 text-sm text-ink-3 hover:text-ink">
            Designsystem
          </Link>
          <form action="/auth/logout" method="post">
            <button type="submit" className="flex h-9 w-full items-center px-3 text-sm text-ink-3 hover:text-ink">
              Logga ut
            </button>
          </form>
        </div>
      </aside>

      <div className="pb-[calc(4.5rem+env(safe-area-inset-bottom))] md:pb-0">{children}</div>

      <nav
        aria-label="Huvudmeny"
        className="fixed inset-x-0 bottom-0 z-20 border-t border-line bg-surface/95 pb-[env(safe-area-inset-bottom)] backdrop-blur md:hidden"
      >
        <ul className="grid h-16 grid-cols-5 items-center">
          {mobileItems.slice(0, 2).map((item) => (
            <MobileLink key={item.href} {...item} active={isActive(pathname, item.href)} />
          ))}
          <li className="flex justify-center">
            <button
              type="button"
              aria-label="Lägg till"
              className="flex h-11 w-11 items-center justify-center rounded-full bg-accent text-accent-ink"
            >
              <Plus aria-hidden size={20} strokeWidth={1.75} />
            </button>
          </li>
          {mobileItems.slice(2).map((item) => (
            <MobileLink key={item.href} {...item} active={isActive(pathname, item.href)} />
          ))}
        </ul>
      </nav>
    </div>
  );
}

function MobileLink({ href, label, icon: Icon, active }: (typeof NAV)[number] & { active: boolean }) {
  return (
    <li>
      <Link
        href={href}
        aria-current={active ? "page" : undefined}
        className={cn("flex flex-col items-center gap-1 text-[11px]", active ? "text-ink" : "text-ink-3")}
      >
        <Icon aria-hidden size={20} strokeWidth={1.5} />
        {label}
      </Link>
    </li>
  );
}
