export function MarketingFooter() {
  return (
    <footer className="border-t border-border/60 py-8">
      <div className="mx-auto flex max-w-6xl items-center justify-between px-6 text-sm text-muted-foreground">
        <span>© {new Date().getFullYear()} vibe-agent</span>
        <span>Built with Claude Code</span>
      </div>
    </footer>
  );
}
