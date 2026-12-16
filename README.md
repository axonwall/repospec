# repospec

**Stop AI coding agents from altering your specs when they can't finish a task.**

`repospec` isolates your project specifications (`SPEC.md`, `specs/`, `constitution.md`) in a **separate Git repository** with independent access controls, mounts it into your code repository via **Git Submodule** or **[`gitkb/meta`](https://github.com/gitkb/meta)**, locks it read-only during coding, bootstraps high-grade specs from existing code using a **Hybrid Static Analyzer + [Eluvix](https://github.com/axonwall/eluvix) Switchyard AI Router**, and integrates cleanly with **[Spec Kit (`speckit.org`)](https://speckit.org)**.

---

## Why `repospec`?

1. **The Spec-Tampering Problem**: AI coding agents routinely weaken `SPEC.md` or acceptance criteria when they hit a hard bug ("reward hacking"). By moving specs into a dedicated repository (`CODEOWNERS`, branch protection, read-only deploy keys for coding agents) and enforcing OS-level read-only permissions (`0o444`/`0o555`) + SHA-256 verification in Code Mode, agents cannot alter the target contract.
2. **Great Specs Eliminate Expensive Review Loops**: Inspired by Vigil SOC's [*"If you have great specs, you don't need to prompt code review or live verification"*](https://vigilsoc.org/blog/2026/11/10/great-specs-no-code-review/) (SlopCodeBench), `repospec` synthesizes and lints specs (`repospec lint`) for the **150–1,500-word sweet spot**, concrete **Worked Input/Output Examples** with exact commands and expected outputs, zero ambiguity markers, and **anti-erosion modularity thresholds**.
3. **Brownfield-First + Deep Eluvix Routing**: Already have a codebase? `repospec extract` analyzes modules, CLI commands, HTTP routes, test cases, and function-length erosion, then routes synthesis subtasks across Eluvix Switchyard tiers (`eluvix/fast-local` at `$0.00` for digests, `eluvix/code-specialist` for worked examples, `eluvix/heavy-reasoning` / `eluvix/frontier-verified` for architecture), running `PrivacyGuard` + `PromptGuard` DLP scrubbing before any cloud egress—with full deterministic offline static fallback.

---

## Installation & Build

```bash
pnpm install
pnpm run build
```

Run via `node dist/cli.js` (or link globally with `pnpm link --global` to use `repospec` directly).

---

## Quick Start

### 1. Isolate Specs with a Git Submodule (and Extract from Existing Code)

```bash
repospec init \
  --strategy submodule \
  --extract \
  --hooks \
  --ci
```

This will:
- Analyze your codebase and synthesize `SPEC.md`, `constitution.md`, and `specs/001-baseline/spec.md`
- Create a dedicated spec Git repository (`.spec-repo` mounted as a Git submodule, with `CODEOWNERS` & `GOVERNANCE.md`)
- Configure Spec Kit (`.specify/init-options.json` with `"allow_symlinks": true`, Vigil-enhanced templates, and relative symlinks for `SPEC.md`, `specs/`, and `.specify/memory/constitution.md`)
- Add immutable-spec guardrails to `AGENTS.md`
- Install a Git `pre-commit` verification hook and `.github/workflows/repospec-verify.yml`
- Lock `.repospec.lock.json` and set spec files to read-only (`0o444`/`0o555`)

### 2. Isolate Specs with `gitkb/meta`

```bash
repospec init \
  --strategy meta \
  --spec-path spec \
  --code-path app \
  --extract
```

Generates a `.meta.yaml` workspace manifest where the spec repo is tagged `['spec', 'protected', 'readonly-for-agents']` and the code repo is tagged `['code', 'implementation']`, letting teams scope agent commands with:

```bash
meta --tag code exec -- <agent-or-test-command>
```

### 3. Spec-First Evolution with Spec Kit (`speckit.org`)

When requirements genuinely need to change:

```bash
# 1. Unlock Spec Mode on a new spec branch & feature directory
repospec mode spec --branch spec/rate-limit --feature 002-rate-limit

# 2. Edit the spec inside your AI IDE using Spec Kit slash commands:
#    /speckit.specify -> /speckit.clarify -> /speckit.plan

# 3. Grade spec readiness & anti-erosion thresholds
repospec lint SPEC.md specs/002-rate-limit/spec.md --check-erosion src --strict

# 4. Commit and re-lock Code Mode before running /speckit.implement
repospec mode code --commit -m "spec: add 002-rate-limit contract"
repospec verify
```

---

## Deep Eluvix Integration

`repospec extract` auto-discovers a local Eluvix gateway (`http://127.0.0.1:3588` or Desktop `:3001`, automatically normalizing `localhost` -> `127.0.0.1`) and orchestrates Switchyard tiers intelligently:

| Subtask | Default Switchyard Tier | Notes |
| :--- | :--- | :--- |
| `module-digest` | `eluvix/fast-local` | `$0.00` local inference with `reasoning_effort: "none"` |
| `worked-examples` | `eluvix/code-specialist` | Extracts exact CLI/API commands & expected I/O contracts |
| `architecture-spec` | `eluvix/heavy-reasoning` | Auto-escalates to `eluvix/frontier-verified` for large/high-erosion repos |
| `constitution` | `eluvix/heavy-reasoning` | Encodes governance & modularity invariants |

Before dispatching inference, `repospec` runs a `$0.00` `eluvix_explain_route` dry-run, pins a stable repository context prefix for `PrefixRadixTree` KV-cache reuse, and runs `eluvix_privacy_scrub` (`check_injection: true`) before any non-local cloud call. Preview routing decisions at `$0.00` cost with:

```bash
repospec extract --dry-run
```

---

## CLI Commands

| Command | Purpose |
| :--- | :--- |
| `repospec init` | Scaffold/mount isolated spec repo (`submodule` or `meta`), configure Spec Kit, install hooks/CI, lock Code Mode |
| `repospec extract` | Analyze codebase & synthesize Vigil-grade specs via Eluvix Switchyard (or static fallback) |
| `repospec mode <spec\|code>` | Switch between Spec Mode (writable) and Code Mode (SHA-256 + `0o444`/`0o555` locked) |
| `repospec lock` / `unlock` | Convenience aliases for `mode code` / `mode spec` |
| `repospec verify` | Verify clean spec repo, pinned commit SHA, file SHA-256 hashes, and Spec Kit symlink integrity |
| `repospec lint` | Grade specs for Vigil SOC / SlopCodeBench readiness and measure codebase erosion |
| `repospec doctor` | Inspect `git`, `meta`, `specify`, Eluvix Switchyard connectivity, and lock health |

### Key Flags & Environment Variables

- `repospec init`: `--strategy <submodule|meta>`, `--spec-repo <urlOrPath>`, `--spec-path <dir>`, `--code-path <dir>`, `--no-speckit`, `--run-specify`, `--agent <key>`, `--hooks`, `--ci`, `--claude`, `--eluvix-url <url>`, `--extract`, `--provider <auto|eluvix|openai|anthropic|gemini|static>`, `--tier <tier>`, `--no-lock`, `--json`.
- `repospec extract`: `--source <dir>`, `--out <specDir>`, `--provider <provider>`, `--tier <tier>`, `--eluvix-url <url>`, `--no-scrub`, `--memory`, `--dry-run`, `--lock`, `--json`.
- `repospec mode <spec|code>`: `--branch <name>`, `--feature <slug>`, `--commit`, `-m, --message <msg>`, `--json`.
- `repospec verify`: `--allow-spec-mode`, `--json`.
- `repospec lint [paths...]`: `--check-erosion [codeDir]`, `--max-erosion <num>` (default `0.55`), `--strict`, `--json`.
- Environment variables:
  - `ELUVIX_BASE_URL` (default `http://127.0.0.1:3588`, auto-discovers `:3588` then `:3001`)
  - `ELUVIX_API_KEY` (or `$XDG_CONFIG_HOME/eluvix/desktop-token` for Desktop `:3001`)
  - `ELUVIX_HOPS` (recursion firewall; `>= 2` blocks nested dispatch)
  - Optional direct provider fallbacks: `OPENAI_API_KEY` (`OPENAI_BASE_URL`, `OPENAI_MODEL`), `ANTHROPIC_API_KEY` (`ANTHROPIC_MODEL`), `GEMINI_API_KEY` (`GEMINI_MODEL`).

---

## Programmatic API

All core modules are exported from `repospec` (`src/index.ts`):

- **Topology**: `scaffoldSpecRepository`, `mountWithSubmodule`, `mountWithMeta`, `readRepospecConfig`, `writeRepospecConfig`
- **Spec Kit & Guardrails**: `configureSpecKit`, `syncAgentGuardrails`
- **Tamper Lock & CI**: `lockSpecs`, `unlockSpecs`, `verifySpecs`, `installGitHook`, `generateGithubWorkflow`
- **Analyzer & Grader**: `analyzeCodebase`, `gradeSpecDocument`
- **Eluvix & Synthesis**: `EluvixClient`, `discoverEluvixClient`, `selectTierForSubtask`, `synthesizeSpecsFromCodebase`

---

## Repository Architecture

```text
src/
├── ai/          # Eluvix Switchyard client (DLP, tiering, KV prefix) & hybrid spec synthesizer
├── analyzer/    # Static codebase scanner, mined test extractor, erosion & Vigil spec grader
├── cli/         # Modular Commander command handlers
├── guard/       # SHA-256 lock manifest, 0o444/0o555 OS lock, verifySpecs, Git hooks & CI
├── speckit/     # Spec Kit (.specify/) config, Vigil templates, brownfield migration & symlinks
├── topology/    # Spec repo scaffolding, git submodule mounting & gitkb/meta .meta.yaml
├── utils/       # Safe execFile (shell: false) & filesystem/permission utilities
├── cli.ts       # CLI entrypoint
├── index.ts     # Public library exports
└── types.ts     # Shared TypeScript interfaces
```

See [SPEC.md](./SPEC.md) for the authoritative, self-hosted RepoSpec specification.

