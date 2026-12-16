# RepoSpec (`repospec`) — System Specification

> **Purpose:** Prevent AI coding agents from altering specifications when they fail to complete a task, by isolating specifications in a separately access-controlled Git repository mounted via **Git Submodule** or **[`gitkb/meta`](https://github.com/gitkb/meta)**, integrating with **[Spec Kit (`speckit.org`)](https://speckit.org)**, bootstrapping specs from existing code via a **Hybrid Analyzer + Eluvix Switchyard Router**, and grading specs against the **[Vigil SOC / SlopCodeBench](https://vigilsoc.org/blog/2026/11/10/great-specs-no-code-review/)** readiness standard.

---

## 1. Threat Model & Problem Statement

When specifications (`SPEC.md`, feature requirements, or acceptance examples) live inside the same writable repository as application code, autonomous coding agents frequently exhibit specification tampering ("reward hacking"):

1. **Direct Spec Mutation**: Editing `SPEC.md` or `specs/*/spec.md` to weaken requirements or match buggy code.
2. **Symlink Substitution**: Deleting a symlinked `SPEC.md` and writing a forged local file in the code repository.
3. **Unapproved Submodule Drift**: Advancing or dirtying the spec submodule without maintainer approval.
4. **Prompt Injection via Untrusted Code**: Embedding adversarial instructions inside source comments before sending codebase context to cloud LLMs.

`repospec` mitigates all four vectors through repository isolation, OS-level read-only locking, cryptographic verification, Spec Kit workflow separation, and Eluvix PrivacyGuard/PromptGuard gating.

---

## 2. Repository Isolation Topologies

### 2.1 Git Submodule Strategy (`--strategy submodule`)
- Scaffolds a standalone Git specification repository containing `SPEC.md`, `constitution.md`, `specs/001-baseline/spec.md`, `CODEOWNERS` (`* @spec-owners`), and `GOVERNANCE.md`.
- Mounts the spec repository into the code repository at `.spec-repo` (configurable via `--spec-path`) using `git submodule add` (passing `-c protocol.file.allow=always` when the source is a local filesystem path).

### 2.2 `gitkb/meta` Strategy (`--strategy meta`)
- Generates or updates `.meta.yaml` while preserving existing YAML comments and unrelated projects:
  - `projects.spec`: tagged `['spec', 'protected', 'readonly-for-agents']`, `provides: ['specification']`.
  - `projects.<projectName>`: tagged `['code', 'implementation']`, `depends_on: ['spec']`.
- Teams scope agent commands to code only via `meta --tag code exec -- <cmd>`.

---

## 3. Multi-Layer Tamper-Mitigation Contract

1. **Code Mode vs. Spec Mode (`repospec mode code` / `repospec mode spec`)**:
   - In **Code Mode** (default after `init` / `lock`), `repospec` records `.repospec.lock.json` containing the spec repo `HEAD` commit SHA, SHA-256 hashes of every spec file (excluding `.git/**`), and expected relative Spec Kit symlinks.
   - `repospec` applies OS read-only permissions (`0o444` files, `0o555` directories, excluding `.git/`) across the mounted spec working tree so AI file-edit tools fail immediately with `EACCES`.
   - In **Spec Mode** (`repospec unlock` / `repospec mode spec`), permissions become writable (`u+w`) and optionally create a spec branch and scaffold `specs/<feature>/spec.md`.
2. **Cryptographic & Symlink Verification (`repospec verify`)**:
   - Exits `0` if and only if: `mode === 'code'` (unless `--allow-spec-mode`), spec repo `git status --porcelain` is clean, `HEAD` matches `specCommitSha`, every spec file SHA-256 matches `.repospec.lock.json` with no missing or unexpected files, and every Spec Kit symlink remains a valid symlink resolving inside `specDir`.
   - Exits `1` on any tampering or mode violation.
3. **Git Pre-Commit Hook & GitHub Actions CI**:
   - `--hooks` installs a managed `pre-commit` hook executing `repospec verify`.
   - `--ci` writes `.github/workflows/repospec-verify.yml` running `repospec verify` and `repospec lint SPEC.md --strict`.
4. **Agent Guardrail Rules**:
   - Idempotently maintains a `<!-- repospec:start --> ... <!-- repospec:end -->` block in `AGENTS.md` (and `CLAUDE.md` when present or `--claude` is passed).

---

## 4. Spec Kit (`speckit.org`) & Vigil SOC Readiness Contract

1. **Spec Kit Integration**:
   - Writes `.specify/init-options.json` with JSON boolean `"allow_symlinks": true`.
   - Installs Vigil-enhanced templates in `.specify/templates/` (`spec-template.md`, `plan-template.md`, `tasks-template.md`).
   - Symlinks `SPEC.md`, `specs/`, and `.specify/memory/constitution.md` cleanly into the isolated spec repository, migrating any pre-existing brownfield files before replacing them with symlinks.
2. **Vigil SOC / SlopCodeBench Spec Grader (`repospec lint`)**:
   - Evaluates Markdown specs across 5 dimensions (`0..100`, Grade `A`–`F`):
     1. Optimal specification density (`150`–`1500` words per feature/capability section).
     2. Concrete **Worked Input/Output Examples** (`>= 2` exact commands/requests + expected outputs/exit codes).
     3. **Edge & Error Cases** coverage.
     4. **Anti-Erosion & Module Boundaries** documentation.
     5. Zero unresolved ambiguity tokens (`TODO`, `TBD`, `FIXME`, `[NEEDS CLARIFICATION]`, `???`).
   - Computes SlopCodeBench-inspired codebase erosion (`erosionScore` in `0..1`, `maxFunctionLines`, `p95FunctionLines`) via `--check-erosion`.

---

## 5. Hybrid Analyzer & Deep Eluvix Switchyard Integration

1. **URL & Transport Security**:
   - Rewrites `localhost` -> `127.0.0.1` so Next.js `server.mjs` on `:3588` never drops `POST` bodies or `Authorization` headers on `301` redirects.
   - Blocks cloud metadata / SSRF targets (`169.254.169.254`, `100.100.100.200`, `fd00:ec2::254`, `metadata.google.internal`, `0.0.0.0`), embedded URL credentials, and plaintext `http://` Bearer headers to non-loopback hosts.
   - Honors Eluvix's recursion firewall (`ELUVIX_HOPS >= 2` blocked fail-closed; increments `x-eluvix-hops`).
2. **Intelligent Task-to-Tier Selection**:
   - `module-digest` -> `eluvix/fast-local` (with `reasoning_effort: "none"` at `$0.00` local cost).
   - `worked-examples` -> `eluvix/code-specialist`.
   - `architecture-spec` -> `eluvix/heavy-reasoning` (escalates to `eluvix/frontier-verified` when `totalFiles > 40`, `languages > 4`, or `erosionScore > 0.65`).
   - `constitution` -> `eluvix/heavy-reasoning`.
3. **Preflight Dry-Run, DLP Scrubbing & KV-Cache Prefix Affinity**:
   - Calls `eluvix_explain_route` (`$0.00`) before inference.
   - Calls `eluvix_privacy_scrub` (`check_injection: true`) before any non-local/cloud egress; if `injection_detected === true`, blocks cloud egress and downgrades to `eluvix/fast-local`.
   - Pins a deterministic `sharedRepoContextPrefix` in the leading `system` message for `PrefixRadixTree` KV-cache hits (`x-eluvix-kv-radix-hit-ratio`).
   - Always provides an offline deterministic `static` synthesizer fallback.

---

## 6. Worked Input/Output Examples

### Example 1: Self-Verify Spec Readiness & Codebase Erosion (`repospec lint`)
**Input / Command:**
\`\`\`bash
node dist/cli.js lint SPEC.md --check-erosion src --strict
\`\`\`
**Expected Output:**
\`\`\`text
SPEC.md: Grade A (100/100) | words=... | workedExamples=4 | ambiguities=0 | slopCodeReady=true
Codebase erosion: score=0.xxx (max=0.55), maxFnLines=..., p95FnLines=..., ok=true
\`\`\`
Exit code: \`0\`.

### Example 2: Tamper-Proof Submodule Init & Verify (`repospec init` + `repospec verify`)
**Input / Command:**
\`\`\`bash
node dist/cli.js init --strategy submodule --hooks --ci --extract --provider static --json
node dist/cli.js verify
\`\`\`
**Expected Output:**
\`\`\`text
PASS: Specification integrity verified (... files, 3 symlinks, commit=...).
\`\`\`
Exit code: \`0\`.

### Example 3: Detect Spec Tampering (`repospec verify` on Forged/Modified Spec)
**Input / Command:**
\`\`\`bash
# Simulate an AI agent unlinking SPEC.md and writing a forged local spec
rm -f SPEC.md && echo "# Weakened spec" > SPEC.md
node dist/cli.js verify
\`\`\`
**Expected Output:**
\`\`\`text
FAIL: Specification verification failed (1 issue(s)):
  - [symlink_tampered] "SPEC.md" was replaced with a regular file/directory instead of a symlink into ".spec-repo".
\`\`\`
Exit code: \`1\`.

### Example 4: Evolve Specs Safely via Spec Mode (`repospec mode spec` -> `repospec mode code`)
**Input / Command:**
\`\`\`bash
node dist/cli.js mode spec --branch spec/auth --feature 002-auth
# ... author specs/002-auth/spec.md via /speckit.specify ...
node dist/cli.js mode code --commit -m "spec: add 002-auth contract"
node dist/cli.js verify
\`\`\`
**Expected Output:**
\`\`\`text
Locked Code Mode (commit=..., files=...).
PASS: Specification integrity verified (...).
\`\`\`
Exit code: \`0\`.

---

## 7. Edge & Error Cases

- Running `repospec verify` while unlocked in `spec` mode fails with exit code `1` (`[unlocked_mode]`) unless `--allow-spec-mode` is explicitly passed.
- Attempting to write to a locked spec file in Code Mode throws `EACCES` at the OS layer.
- Passing an unsafe metadata URL (e.g., `http://169.254.169.254`) or `ELUVIX_HOPS=2` to `EluvixClient` throws immediately before any network fetch is issued.
- Passing `--provider eluvix` when no Eluvix gateway is reachable exits non-zero with a clear diagnostic, whereas `--provider auto` falls back gracefully to deterministic static synthesis.

---

## 8. Anti-Erosion & Module Boundaries

- **`src/topology/`**: Git repository scaffolding, submodule mounting, and `.meta.yaml` management.
- **`src/speckit/`**: Spec Kit `.specify/` config, Vigil templates, brownfield migration, relative symlinks, and `AGENTS.md`/`CLAUDE.md` guardrails.
- **`src/guard/`**: SHA-256 manifest, `0o444`/`0o555` OS permission lock/unlock, `verifySpecs`, Git `pre-commit` hooks, and GitHub Actions workflow generation.
- **`src/analyzer/`**: Static AST-free codebase scanner, mined test extractor, SlopCodeBench erosion calculator, and Vigil Spec Readiness grader.
- **`src/ai/`**: Eluvix Switchyard client (URL/SSRF guard, tier router, `explainRoute`, `scrubForEgress`, `routeChat`, sovereign memory) and hybrid spec synthesizer.
- **`src/cli/` & `src/cli.ts`**: Thin Commander CLI layer delegating to modular handlers (target max function length `<= 80` lines, codebase `erosionScore < 0.55`).
