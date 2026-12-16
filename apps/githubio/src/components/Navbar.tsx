import Link from 'next/link';

export function Navbar() {
  return (
    <header className="sticky top-0 z-50 border-b border-slate-800/80 bg-[#070b14]/85 backdrop-blur-md">
      <div className="mx-auto flex max-w-6xl items-center justify-between px-6 py-3.5">
        <Link href="/" className="flex items-center gap-2.5 font-semibold tracking-tight text-white">
          <span className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-emerald-400/40 bg-emerald-500/15 font-mono text-xs text-emerald-300">
            RS
          </span>
          <span className="text-base">repospec</span>
        </Link>

        <nav className="flex items-center gap-6 text-sm text-slate-300">
          <Link href="/#why" className="hidden sm:inline hover:text-white transition-colors">
            Why RepoSpec
          </Link>
          <Link href="/#topologies" className="hidden md:inline hover:text-white transition-colors">
            Topologies
          </Link>
          <Link href="/#eluvix" className="hidden md:inline hover:text-white transition-colors">
            Eluvix
          </Link>
          <Link href="/docs" className="hover:text-emerald-300 transition-colors font-medium">
            Docs
          </Link>
          <a
            href="https://github.com/axonwall/repospec"
            target="_blank"
            rel="noopener noreferrer"
            className="rounded-md border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs font-medium text-slate-200 hover:border-emerald-400/50 hover:text-white transition-colors"
          >
            GitHub
          </a>
        </nav>
      </div>
    </header>
  );
}
