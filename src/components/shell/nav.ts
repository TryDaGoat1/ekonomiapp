import { CalendarRange, Home, Lightbulb, ListOrdered, Settings, Target, type LucideIcon } from "lucide-react";

export interface NavItem {
  href: string;
  label: string;
  icon: LucideIcon;
  /** Visas i mobilens bottenfält */
  mobile: boolean;
}

export const NAV: readonly NavItem[] = [
  { href: "/", label: "Översikt", icon: Home, mobile: true },
  { href: "/transaktioner", label: "Transaktioner", icon: ListOrdered, mobile: true },
  { href: "/planera", label: "Planera", icon: Target, mobile: true },
  { href: "/framtid", label: "Framtid", icon: CalendarRange, mobile: true },
  { href: "/insikter", label: "Insikter", icon: Lightbulb, mobile: false },
  { href: "/installningar", label: "Inställningar", icon: Settings, mobile: false },
];
