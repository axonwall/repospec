import Link from 'next/link';

export default function DocsPage() {
  return (
    <div className="mx-auto max-w-6xl px-6 py-12">
      <div className="grid gap-10 lg:grid-cols-[220px_1fr]">
        {/* Sidebar */}
        <aside className="hidden lg:block">
          <div className="sticky top-20 space-y-2 text-sm">
            <div className="mb-3 text-xs font-semibold uppercase tracking-wider text-slate-400">
              Documentation
            </div>
            {[
              ['#quickstart', 'Quickstart'],
              ['#topologies', 'Submodule vs gitkb/meta'],
              ['#tamper-shield', 'Tamper Lock & Verify'],
              ['#speckit', 'Spec Kit Workflow'],
              ['#eluvix', 'Eluvix Switchyard'],
              ['#vigil', 'Spec Readiness Grader'],
              ['#cli', 'CLI & Env Reference'],
            ].map(([href, label]) => (
              <a
                key={href}
                href={href}
                className="block rounded-md px-2.5 py-1.5 text-slate-400 hover:bg-slate-900 hover:text-emerald-300 transition-colors"
              >
                {label}
              </a>
            ))}
          </div>
        </aside>

        {/* Content */}
        <article className="space-y-14 text-slate-300">
          <header className="border-b border-slate-800 pb-8">
            <div className="text-xs font-mono uppercase tracking-wider text-emerald-300">
              RepoSpec Documentation
            </div>
            <h1 className="mt-2 text-3xl font-bold text-white sm:text-4xl">
              Tamper-Proof Specification Engineering
            </h1>
            <p className="mt-3 max-w-2xl text-slate-300">
              Everything you need to isolate specs in a dedicated Git repo, extract baseline specs
              from existing code, route synthesis through Eluvix, and evolve software spec-first
              with Spec Kit.
            </p>
          </header>

          <section id="quickstart" className="space-y-4">
            <h2 className="text-2xl font-bold text-white">1. Installation &amp; Quickstart</h2>
            <p>
              Build from the monorepo or install <code className="text-emerald-300">repospec</code>{' '}
              globally, then initialize your project in one command:
            </p>
            <pre className="overflow-x-auto rounded-lg border border-slate-800 bg-[#0b111e] p-4 text-xs sm:text-sm text-slate-200">
{`pnpm install
pnpm run build

# Bootstrap an isolated spec repo + extract baseline specs from existing code
node packages/repospec/dist/cli.js init \\
  --strategy submodule \\
  --extract \\
  --hooks \\
  --ci`}
            </pre>
          </section>

          <section id="topologies" className="space-y-4">
            <h2 className="text-2xl font-bold text-white">2. Topologies: Submodule vs gitkb/meta</h2>
            <p>
              Choose the isolation strategy that matches your repository layout:
            </p>
            <div className="grid gap-4 md:grid-cols-2">
              <div className="rounded-lg border border-slate-800 bg-slate-900/40 p-5">
                <h3 className="font-semibold text-white">Git Submodule (Default)</h3>
                <p className="mt-2 text-sm text-slate-400">
                  Mounts the spec repo at <code className="text-slate-200">.spec-repo</code>.
                  Ideal for single-repo projects where you want Git commit pinning and GitHub
                  Actions submodule verification.
                </p>
                <pre className="mt-3 overflow-x-auto rounded bg-slate-950 p-3 text-xs text-cyan-300">
                  repospec init --strategy submodule --spec-repo git@github.com:org/app-spec.git
                </pre>
              </div>
              <div className="rounded-lg border border-slate-800 bg-slate-900/40 p-5">
                <h3 className="font-semibold text-white">gitkb/meta (.meta.yaml)</h3>
                <p className="mt-2 text-sm text-slate-400">
                  Manages <code className="text-slate-200">.meta.yaml</code> with separate{' '}
                  <code className="text-slate-200">spec</code> and{' '}
                  <code className="text-slate-200">code</code> tags, preserving comments and
                  unrelated repos.
                </p>
                <pre className="mt-3 overflow-x-auto rounded bg-slate-950 p-3 text-xs text-cyan-300">
                  meta --tag code exec -- pnpm test
                </pre>
              </div>
            </div>
          </section>

          <section id="tamper-shield" className="space-y-4">
            <h2 className="text-2xl font-bold text-white">3. Multi-Layer Tamper Shield</h2>
            <ul className="list-disc space-y-2 pl-5 text-sm sm:text-base">
              <li>
                <strong>OS Read-Only Locking</strong>: In Code Mode, files in the mounted spec
                working tree are <code className="text-emerald-300">0o444</code> and directories are{' '}
                <code className="text-emerald-300">0o555</code> (while keeping{' '}
                <code className="text-emerald-300">.git/</code> writable).
              </li>
              <li>
                <strong>Cryptographic + Symlink Verification</strong>:{' '}
                <code className="text-emerald-300">repospec verify</code> checks clean Git status,
                pinned <code className="text-emerald-300">HEAD</code> commit SHA, SHA-256 of every
                spec file, and confirms <code className="text-emerald-300">SPEC.md</code>,{' '}
                <code className="text-emerald-300">specs/</code>, and{' '}
                <code className="text-emerald-300">.specify/memory/constitution.md</code> remain
                valid symlinks into the spec repo.
              </li>
              <li>
                <strong>Git Hooks &amp; CI</strong>: <code className="text-emerald-300">--hooks</code>{' '}
                installs a <code className="text-emerald-300">pre-commit</code> check and{' '}
                <code className="text-emerald-300">--ci</code> writes{' '}
                <code className="text-emerald-300">.github/workflows/repospec-verify.yml</code>.
              </li>
            </ul>
          </section>

          <section id="speckit" className="space-y-4">
            <h2 className="text-2xl font-bold text-white">4. Spec Kit (speckit.org) Workflow</h2>
            <p>
              To evolve requirements legitimately, switch to Spec Mode, author with Spec Kit slash
              commands, lint, and re-lock before coding:
            </p>
            <pre className="overflow-x-auto rounded-lg border border-slate-800 bg-[#0b111e] p-4 text-xs sm:text-sm text-slate-200">
{`repospec mode spec --branch spec/auth --feature 002-auth
# Inside your AI IDE: /speckit.specify -> /speckit.clarify -> /speckit.plan
repospec lint SPEC.md specs/002-auth/spec.md --strict
repospec mode code --commit -m "spec: add 002-auth contract"
# Now implement against the locked spec: /speckit.implement`}
            </pre>
          </section>

          <section id="eluvix" className="space-y-4">
            <h2 className="text-2xl font-bold text-white">5. Eluvix, OpenAI-Compatible &amp; Direct Providers</h2>
            <p>
              <code className="text-emerald-300">repospec extract</code> auto-discovers a local
              Eluvix gateway (<code className="text-slate-200">http://127.0.0.1:3588</code> or
              Desktop <code className="text-slate-200">:3001</code>), normalizes{' '}
              <code className="text-slate-200">localhost</code> to{' '}
              <code className="text-slate-200">127.0.0.1</code>, enforces SSRF and{' '}
              <code className="text-slate-200">ELUVIX_HOPS &lt; 2</code> loop guards, runs{' '}
              <code className="text-slate-200">eluvix_explain_route</code> dry-runs, and scrubs
              prompts via <code className="text-slate-200">eluvix_privacy_scrub</code> before cloud
              egress. You can also target any OpenAI-compatible endpoint (Ollama, vLLM, LM Studio)
              via <code className="text-slate-200">OPENAI_BASE_URL</code> or{' '}
              <code className="text-slate-200">--base-url</code>, or use direct API keys for
              OpenAI, Anthropic, and Gemini. If no AI endpoint is reachable,{' '}
              <code className="text-emerald-300">--provider auto</code> falls back cleanly to
              deterministic static synthesis.
            </p>
          </section>

          <section id="vigil" className="space-y-4">
            <h2 className="text-2xl font-bold text-white">6. Spec Readiness Grader &amp; Erosion</h2>
            <p>
              Inspired by{' '}
              <a
                href="https://vigilsoc.org/blog/2026/11/10/great-specs-no-code-review/"
                target="_blank"
                rel="noopener noreferrer"
                className="text-emerald-300 underline"
              >
                Vigil SOC&apos;s blog post on great specs
              </a>
              , <code className="text-emerald-300">repospec lint</code> enforces 150–1,500-word
              spec density, at least 2 concrete Worked Input/Output Examples, Edge &amp; Error Cases,
              Anti-Erosion Module Boundaries, zero ambiguity markers, and low function-concentration
              erosion (<code className="text-slate-200">erosionScore &lt;= 0.55</code>).
            </p>
          </section>

          <section id="cli" className="space-y-4">
            <h2 className="text-2xl font-bold text-white">7. CLI &amp; Environment Reference</h2>
            <pre className="overflow-x-auto rounded-lg border border-slate-800 bg-[#0b111e] p-4 text-xs text-slate-200">
{`Commands:
  repospec init      [--strategy submodule|meta] [--extract] [--hooks] [--ci] [--claude]
  repospec extract   [--source dir] [--provider auto|eluvix|openai|anthropic|gemini|static] [--dry-run] [--memory]
  repospec mode      <spec|code> [--branch name] [--feature slug] [--commit] [-m msg]
  repospec verify    [--allow-spec-mode] [--json]
  repospec lint      [paths...] [--check-erosion [codeDir]] [--max-erosion 0.55] [--strict]
  repospec doctor    [--eluvix-url url] [--json]

Environment Variables:
  ELUVIX_BASE_URL    Default http://127.0.0.1:3588 (auto-probes :3588 then :3001)
  ELUVIX_API_KEY     Scoped elx_... key (or desktop-token for :3001)
  ELUVIX_HOPS        Recursion guard counter (>= 2 blocks nested dispatch)`}
            </pre>
            <div>
              <Link href="/" className="text-sm font-medium text-emerald-300 hover:underline">
                ← Back to Overview
              </Link>
            </div>
          </section>
        </article>
      </div>
    </div>
  );
}
