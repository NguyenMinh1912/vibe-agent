import Link from "next/link";

const navItems = [
  { href: "/inbox", label: "Inbox" },
  { href: "/projects", label: "Projects" },
  { href: "/issues", label: "Issues" },
];

export function AppSidebar() {
  return (
    <aside className="hidden w-60 shrink-0 border-r border-border/60 bg-muted/20 md:block">
      <div className="flex h-14 items-center px-4 font-semibold tracking-tight">
        vibe-agent
      </div>
      <nav className="flex flex-col gap-1 px-2 py-2 text-sm">
        {navItems.map((item) => (
          <Link
            key={item.href}
            href={item.href}
            className="rounded-md px-3 py-1.5 text-muted-foreground transition-colors hover:bg-accent hover:text-accent-foreground"
          >
            {item.label}
          </Link>
        ))}
      </nav>
    </aside>
  );
}
