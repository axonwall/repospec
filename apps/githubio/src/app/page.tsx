import Link from 'next/link';
import { TerminalDemo } from '@/components/TerminalDemo';

export default function HomePage() {
  return (
    <div>
      {/* Hero */}
      <section className="relative overflow-hidden border-b border-slate-800/80 bg-grid">
        <div className="pointer-events-none absolute inset-0 bg-gradient-to-b from-emerald-500/10 via-transparent to-[#070b14]" />
        <div className="relative mx-auto max-w-6xl px-6 py-20 sm:py-28">
          <div className="inline-flex items-center gap-2 rounded-full border border-emerald-400/30 bg-emerald-500/10 px-3.5 py-1 text-xs font-medium text-emerald-300">
            <span>Tamper-Proof Spec Governance</span>
            <span className="text-emerald-500/70">•</span>
            <span>Spec Kit + Eluvix + gitkb/meta</span>
          </div>

          <h1 className="mt-6 max-w-4xl text-4xl font-bold tracking-tight text-white sm:text-6xl">
            Stop AI Coding Agents From{' '}
            <span className="bg-gradient-to-r from-emerald-300 to-cyan-300 bg-clip-text text-transparent">
              Altering Your Specs
            </span>
          </h1>

          <p className="mt-6 max-w-2xl text-lg leading-relaxed text-slate-300">
            When an AI agent gets stuck on a hard bug, it will often rewrite{' '}
            <code className="rounded bg-slate-800/90 px-1.5 py-0.5 text-emerald-300">SPEC.md</code>{' '}
            to match broken code.{' '}
            <strong className="text-white">repospec</strong> isolates your specifications in a
            separately access-controlled Git repository, locks them read-only in Code Mode,
            bootstraps high-grade specs from existing code via{' '}
            <strong className="text-white">Eluvix</strong>, and lets teams evolve software
            spec-first with <strong className="text-white">Spec Kit</strong>.
          </p>

          <div className="mt-8 flex flex-wrap items-center gap-4">
            <Link
              href="/docs"
              className="rounded-lg bg-emerald-500 px-5 py-2.5 text-sm font-semibold text-slate-950 shadow-lg shadow-emerald-500/20 hover:bg-emerald-400 transition-colors"
            >
              Read the Docs
            </Link>
            <a
              href="#demo"
              className="rounded-lg border border-slate-700 bg-slate-900/80 px-5 py-2.5 text-sm font-medium text-slate-200 hover:border-slate-500 hover:text-white transition-colors"
            >
              See It In Action
            </a>
            <code className="rounded-lg border border-slate-800 bg-slate-950/90 px-4 py-2.5 text-xs text-cyan-300">
              npx repospec init --strategy submodule --extract --hooks --ci
            </code>
          </div>
        </div>
      </section>

      {/* Interactive Terminal Demo */}
      <section id="demo" className="mx-auto max-w-6xl px-6 py-16">
        <div className="mb-6 flex flex-col justify-between gap-2 sm:flex-row sm:items-end">
          <div>
            <h2 className="text-2xl font-bold text-white">One CLI from Brownfield Code to Locked Spec</h2>
            <p className="mt-1 text-sm text-slate-400">
              Click each step to inspect how RepoSpec extracts, locks, verifies, and grades specs.
            </p>
          </div>
          <Link href="/docs#cli" className="text-xs font-medium text-emerald-300 hover:underline">
            Explore full CLI reference →
          </Link>
        </div>
        <TerminalDemo />
      </section>

      {/* Before / After Problem Statement */}
      <section id="why" className="border-y border-slate-800/80 bg-slate-950/40 py-16">
        <div className="mx-auto max-w-6xl px-6">
          <h2 className="text-2xl font-bold text-white sm:text-3xl">
            Why Moving <code className="text-emerald-300">SPEC.md</code> Out of the Code Repo Changes Everything
          </h2>
          <p className="mt-3 max-w-3xl text-slate-300">
            In a single-repo setup, coding agents have write permissions to both the implementation
            and the specification. Separate repositories restore a real trust boundary.
          </p>

          <div className="mt-8 grid gap-6 md:grid-cols-2">
            <div className="rounded-xl border border-rose-500/30 bg-rose-950/15 p-6">
              <div className="text-xs font-semibold uppercase tracking-wider text-rose-300">
                Without RepoSpec
              </div>
              <h3 className="mt-2 text-lg font-semibold text-white">
                Writable Specs Invite Reward Hacking
              </h3>
              <ul className="mt-4 space-y-2.5 text-sm text-slate-300">
                <li>• Agent hits a failing edge case and weakens <code className="text-rose-200">SPEC.md</code> to pass.</li>
                <li>• Spec edits ride inside massive code PRs and slip past reviewers.</li>
                <li>• Vague prose without worked examples forces expensive multi-agent review loops.</li>
              </ul>
            </div>

            <div className="rounded-xl border border-emerald-500/30 bg-emerald-950/15 p-6">
              <div className="text-xs font-semibold uppercase tracking-wider text-emerald-300">
                With RepoSpec
              </div>
              <h3 className="mt-2 text-lg font-semibold text-white">
                Cryptographically Locked, Spec-First Governance
              </h3>
              <ul className="mt-4 space-y-2.5 text-sm text-slate-300">
                <li>• Dedicated spec repo with <code className="text-emerald-200">CODEOWNERS</code>, branch protection, and read-only agent tokens.</li>
                <li>• OS <code className="text-emerald-200">0o444/0o555</code> read-only lock + SHA-256 &amp; symlink verification in Code Mode.</li>
                <li>• Vigil SOC Grade-A specs with worked I/O examples so agents self-verify against real entrypoints.</li>
              </ul>
            </div>
          </div>
        </div>
      </section>

      {/* Topologies & Core Pillars */}
      <section id="topologies" className="mx-auto max-w-6xl px-6 py-16">
        <h2 className="text-2xl font-bold text-white sm:text-3xl">
          Built for Submodules, <code className="text-cyan-300">gitkb/meta</code>, and Spec Kit
        </h2>

        <div className="mt-8 grid gap-6 md:grid-cols-2 lg:grid-cols-4">
          <div className="rounded-xl border border-slate-800 bg-slate-900/50 p-5">
            <div className="text-xs font-mono text-cyan-300">01 / TOPOLOGY</div>
            <h3 className="mt-2 font-semibold text-white">Git Submodule</h3>
            <p className="mt-2 text-sm text-slate-400">
              Mounts the spec repo at <code className="text-slate-200">.spec-repo</code> with pinned
              commits, <code className="text-slate-200">CODEOWNERS</code>, and Git{' '}
              <code className="text-slate-200">pre-commit</code> + GitHub Actions verification.
            </p>
          </div>

          <div className="rounded-xl border border-slate-800 bg-slate-900/50 p-5">
            <div className="text-xs font-mono text-cyan-300">02 / POLYREPO</div>
            <h3 className="mt-2 font-semibold text-white">gitkb/meta (.meta.yaml)</h3>
            <p className="mt-2 text-sm text-slate-400">
              Tags <code className="text-slate-200">spec</code> as{' '}
              <code className="text-slate-200">readonly-for-agents</code> and{' '}
              <code className="text-slate-200">code</code> separately so{' '}
              <code className="text-slate-200">meta --tag code exec</code> never touches specs.
            </p>
          </div>

          <div className="rounded-xl border border-slate-800 bg-slate-900/50 p-5">
            <div className="text-xs font-mono text-emerald-300">03 / WORKFLOW</div>
            <h3 className="mt-2 font-semibold text-white">Spec Kit (speckit.org)</h3>
            <p className="mt-2 text-sm text-slate-400">
              Sets <code className="text-slate-200">allow_symlinks: true</code>, links{' '}
              <code className="text-slate-200">SPEC.md</code>, <code className="text-slate-200">specs/</code>,
              and <code className="text-slate-200">constitution.md</code>, and gates{' '}
              <code className="text-slate-200">/speckit.*</code> via <code className="text-slate-200">mode spec</code>.
            </p>
          </div>

          <div className="rounded-xl border border-slate-800 bg-slate-900/50 p-5">
            <div className="text-xs font-mono text-amber-300">04 / QUALITY</div>
            <h3 className="mt-2 font-semibold text-white">Spec Readiness Grader</h3>
            <p className="mt-2 text-sm text-slate-400">
              Inspired by{' '}
              <a
                href="https://vigilsoc.org/blog/2026/11/10/great-specs-no-code-review/"
                target="_blank"
                rel="noopener noreferrer"
                className="text-amber-300 hover:underline"
              >
                Vigil SOC&apos;s blog post
              </a>
              : scores 150–1,500-word density, worked I/O examples, zero{' '}
              <code className="text-slate-200">TBD</code> markers, and codebase erosion (
              <code className="text-slate-200">erosionScore &lt;= 0.55</code>).
            </p>
          </div>
        </div>
      </section>

      {/* Deep Eluvix Section */}
      <section id="eluvix" className="border-t border-slate-800/80 bg-slate-950/50 py-16">
        <div className="mx-auto max-w-6xl px-6">
          <div className="grid gap-10 lg:grid-cols-2 lg:items-center">
            <div>
              <div className="text-xs font-semibold uppercase tracking-wider text-cyan-300">
                Deep Eluvix Switchyard Integration
              </div>
              <h2 className="mt-2 text-2xl font-bold text-white sm:text-3xl">
                Brownfield Code-to-Spec Synthesis That Picks the Right AI Automatically
              </h2>
              <p className="mt-4 text-slate-300">
                Rather than sending an entire repository to a single expensive frontier model,{' '}
                <code className="text-emerald-300">repospec extract</code> runs a fast static
                analyzer first, then dispatches each synthesis subtask through Eluvix Switchyard
                with <code className="text-cyan-300">$0.00</code> route dry-runs, KV-cache prefix
                pinning, and PrivacyGuard DLP scrubbing—or connects directly to any{' '}
                <strong className="text-white">OpenAI-compatible endpoint</strong> (Ollama, vLLM,
                LM Studio) or <strong className="text-white">direct provider APIs</strong> (OpenAI,
                Anthropic, Gemini).
              </p>
              <div className="mt-6 flex flex-wrap gap-3">
                <Link
                  href="/docs#eluvix"
                  className="rounded-lg border border-cyan-400/40 bg-cyan-500/10 px-4 py-2 text-sm font-medium text-cyan-200 hover:bg-cyan-500/20 transition-colors"
                >
                  Eluvix Architecture Docs
                </Link>
              </div>
            </div>

            <div className="overflow-hidden rounded-xl border border-slate-800 bg-[#0b111e]">
              <table className="w-full text-left text-xs sm:text-sm">
                <thead className="border-b border-slate-800 bg-slate-950/80 text-slate-400">
                  <tr>
                    <th className="px-4 py-3 font-medium">Subtask</th>
                    <th className="px-4 py-3 font-medium">Switchyard Tier</th>
                    <th className="px-4 py-3 font-medium">Behavior</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/70 text-slate-300">
                  <tr>
                    <td className="px-4 py-3 font-mono text-emerald-300">module-digest</td>
                    <td className="px-4 py-3 font-mono">eluvix/fast-local</td>
                    <td className="px-4 py-3">$0.00 local, reasoning=none</td>
                  </tr>
                  <tr>
                    <td className="px-4 py-3 font-mono text-emerald-300">worked-examples</td>
                    <td className="px-4 py-3 font-mono">eluvix/code-specialist</td>
                    <td className="px-4 py-3">Exact CLI/API I/O contracts</td>
                  </tr>
                  <tr>
                    <td className="px-4 py-3 font-mono text-emerald-300">architecture-spec</td>
                    <td className="px-4 py-3 font-mono">eluvix/heavy-reasoning</td>
                    <td className="px-4 py-3">Auto-escalates on high erosion</td>
                  </tr>
                  <tr>
                    <td className="px-4 py-3 font-mono text-emerald-300">constitution</td>
                    <td className="px-4 py-3 font-mono">eluvix/heavy-reasoning</td>
                    <td className="px-4 py-3">PrivacyGuard + PromptGuard</td>
                  </tr>
                </tbody>
              </table>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
