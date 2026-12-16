import type { Metadata } from 'next';
import './globals.css';
import { Navbar } from '@/components/Navbar';

export const metadata: Metadata = {
  title: 'RepoSpec — Tamper-Proof Spec Repositories for AI Coding Agents',
  description:
    'Isolate SPEC.md in a separate Git repository (submodule or gitkb/meta), lock specs read-only during coding, synthesize specs from existing code via Eluvix, and evolve spec-first with Spec Kit.',
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body className="min-h-screen antialiased selection:bg-emerald-500/30 selection:text-emerald-100">
        <Navbar />
        <main>{children}</main>
        <footer className="border-t border-slate-800/80 bg-slate-950/70 py-10 text-sm text-slate-400">
          <div className="mx-auto flex max-w-6xl flex-col items-start justify-between gap-4 px-6 sm:flex-row sm:items-center">
            <div>
              <span className="font-semibold text-slate-200">repospec</span> · MIT License ·
              Tamper-proof specification isolation, Spec Kit &amp; Eluvix routing
            </div>
            <div className="flex flex-wrap gap-5">
              <a
                href="https://speckit.org"
                target="_blank"
                rel="noopener noreferrer"
                className="hover:text-emerald-300 transition-colors"
              >
                Spec Kit
              </a>
              <a
                href="https://github.com/gitkb/meta"
                target="_blank"
                rel="noopener noreferrer"
                className="hover:text-emerald-300 transition-colors"
              >
                gitkb/meta
              </a>
              <a
                href="https://vigilsoc.org/blog/2026/11/10/great-specs-no-code-review/"
                target="_blank"
                rel="noopener noreferrer"
                className="hover:text-emerald-300 transition-colors"
              >
                Vigil SOC Research
              </a>
              <a
                href="https://github.com/axonwall/repospec"
                target="_blank"
                rel="noopener noreferrer"
                className="hover:text-emerald-300 transition-colors"
              >
                GitHub
              </a>
            </div>
          </div>
        </footer>
      </body>
    </html>
  );
}
