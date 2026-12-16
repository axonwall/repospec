'use client';

import { useState } from 'react';

interface DemoTab {
  id: string;
  label: string;
  command: string;
  output: string;
}

const TABS: DemoTab[] = [
  {
    id: 'init',
    label: '1. Init & Extract',
    command: 'repospec init --strategy submodule --extract --hooks --ci',
    output: `Analyzed "payments-api": 24 files, 1840 lines, erosion=0.294
Eluvix Switchyard Routing Receipts:
  module-digest     -> eluvix/fast-local      (ollama-local, $0.00, reasoning=none)
  worked-examples   -> eluvix/code-specialist (qwen3-coder, local)
  architecture-spec -> eluvix/heavy-reasoning (PrivacyGuard scrubbed, KV hit 75%)
  constitution      -> eluvix/heavy-reasoning (PrivacyGuard scrubbed, KV hit 82%)

Initialized RepoSpec (submodule) for "payments-api".
  Spec repo: /workspace/payments-api/.spec-repo
  Mode: code (read-only locked 0o444/0o555)
  Spec Kit symlinks: SPEC.md, specs/, .specify/memory/constitution.md`,
  },
  {
    id: 'tamper',
    label: '2. Tamper Blocked',
    command: 'rm -f SPEC.md && echo "# Weakened spec" > SPEC.md && repospec verify',
    output: `FAIL: Specification verification failed (1 issue(s)):
  - [symlink_tampered] "SPEC.md" was replaced with a regular file/directory
    instead of a symlink into ".spec-repo".

Exit code: 1 (blocked by pre-commit hook & GitHub Actions CI)`,
  },
  {
    id: 'speckit',
    label: '3. Spec-First Evolution',
    command:
      'repospec mode spec --branch spec/rate-limit --feature 002-rate-limit && repospec mode code --commit -m "spec: add 002-rate-limit"',
    output: `Unlocked Spec Mode (working tree writable).
  Spec branch: spec/rate-limit
  Feature spec: .spec-repo/specs/002-rate-limit/spec.md
# Edit with Spec Kit: /speckit.specify -> /speckit.clarify -> /speckit.plan
Locked Code Mode (commit=cf0be902, files=7).
PASS: Specification integrity verified (7 files, 3 symlinks).`,
  },
  {
    id: 'lint',
    label: '4. Vigil Spec Lint',
    command: 'repospec lint SPEC.md --check-erosion src --strict',
    output: `SPEC.md: Grade A (100/100) | words=1248 | workedExamples=4 | ambiguities=0 | slopCodeReady=true
Codebase erosion: score=0.375 (max=0.55), maxFnLines=149, p95FnLines=65, ok=true`,
  },
];

export function TerminalDemo() {
  const [activeId, setActiveId] = useState<string>(TABS[0].id);
  const active = TABS.find((t) => t.id === activeId) ?? TABS[0];

  return (
    <div className="overflow-hidden rounded-xl border border-slate-800 bg-[#0b111e] shadow-2xl shadow-black/50">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 bg-slate-950/80 px-4 py-2.5">
        <div className="flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-full bg-rose-500/70" />
          <span className="h-2.5 w-2.5 rounded-full bg-amber-400/70" />
          <span className="h-2.5 w-2.5 rounded-full bg-emerald-400/70" />
        </div>
        <div className="flex flex-wrap gap-1.5">
          {TABS.map((tab) => {
            const selected = tab.id === active.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveId(tab.id)}
                className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors cursor-pointer ${
                  selected
                    ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
                    : 'text-slate-400 hover:text-slate-200 border border-transparent'
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </div>
      </div>

      <div className="p-5 font-mono text-xs sm:text-sm leading-relaxed">
        <div className="text-emerald-300">
          <span className="text-slate-500">$ </span>
          {active.command}
        </div>
        <pre className="mt-3 whitespace-pre-wrap text-slate-300">{active.output}</pre>
      </div>
    </div>
  );
}
