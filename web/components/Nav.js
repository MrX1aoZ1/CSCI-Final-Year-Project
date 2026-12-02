"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

const LINKS = [
  { href: "/", label: "Overview" },
  { href: "/elicit", label: "Choose a rule" },
  { href: "/mnw", label: "MNW" },
  { href: "/rr", label: "Round-robin" },
];

function currentPath(pathname) {
  if (!pathname || pathname === "/") return "/";
  return pathname.endsWith("/") ? pathname.slice(0, -1) : pathname;
}

export function Nav() {
  const pathname = currentPath(usePathname());
  return (
    <nav className="site-nav" aria-label="Pages">
      <span className="nav-brand">Fair division</span>
      {LINKS.map((link) => (
        <Link key={link.href} href={link.href} aria-current={pathname === link.href ? "page" : undefined}>
          {link.label}
        </Link>
      ))}
    </nav>
  );
}
