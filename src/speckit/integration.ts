import fs from 'node:fs';
import path from 'node:path';
import type { RepospecConfig } from '../types.js';
import { execCommand, isBinaryAvailable } from '../utils/exec.js';
import {
  copyDirRecursive,
  ensureRelativeSymlink,
  fileExists,
  isDirectory,
  readJsonFile,
  setTreePermissions,
  writeJsonFile,
} from '../utils/fs.js';

export const GUARDRAIL_START = '<!-- repospec:start -->';
export const GUARDRAIL_END = '<!-- repospec:end -->';

export const VIGIL_SPEC_TEMPLATE_MD = `# Feature [NNN]: [Feature Title]

## Overview

[Concise summary of the problem, user need, and target boundary — aim for 150-1500 words per feature spec.]

## User Stories

- As a [role], I want [capability] so that [measurable outcome].

## Functional Requirements

- **FR-001**: [Observable behavior with concrete inputs, outputs, and error handling.]
- **FR-002**: [Boundary and validation invariant.]

## Worked Input/Output Examples

### Example 1: Happy Path Invocation
**Input / Command:**
\`\`\`bash
# Exact command, HTTP request, or function call
\`\`\`
**Expected Output:**
\`\`\`text
# Exact expected stdout, JSON response, or return value
\`\`\`
Exit code: \`0\`.

### Example 2: Error / Rejection Path
**Input / Command:**
\`\`\`bash
# Invalid input or boundary violation
\`\`\`
**Expected Output:**
Exit code: \`1\` (or HTTP 4xx) with explicit diagnostic message.

## Edge & Error Cases

- [Empty/missing inputs, malformed syntax, permission errors, and failure modes.]

## Anti-Erosion & Module Boundaries

- Keep helper functions focused (\`<= 80\` lines) and avoid duplicating validation/serialization logic.
- [Specify which modules own domain logic vs CLI/HTTP/storage adapters.]
`;

export const VIGIL_PLAN_TEMPLATE_MD = `# Implementation Plan: [Feature Title]

## Architecture & Module Seams

- **Domain / Core**: [Pure logic modules]
- **Adapters / CLI / API**: [Entrypoint wiring]
- **Verification**: [Exact worked examples from \`spec.md\` that must pass]

## Anti-Erosion Checks

- Target max function length \`<= 80\` lines.
- Reuse existing project helpers instead of duplicating logic.

## Step-by-Step Plan

1. [Step 1]
2. [Step 2]
3. Run live entrypoints against all Worked Input/Output Examples in \`spec.md\`.
`;

export const VIGIL_TASKS_TEMPLATE_MD = `# Tasks: [Feature Title]

- [ ] T001 Verify Spec Mode is unlocked only if updating spec, or Code Mode is locked before implementing
- [ ] T002 Implement core domain logic within documented module boundaries
- [ ] T003 Wire CLI/API entrypoint and error handling
- [ ] T004 Execute every Worked Input/Output Example from \`spec.md\` and record outputs
- [ ] T005 Run \`repospec verify\` and \`repospec lint --check-erosion\`
`;

export interface ConfigureSpecKitOptions {
  agent?: string;
  runSpecifyCli?: boolean;
  specsLinkName?: string;
  rootSpecLinkName?: string;
  constitutionRelPath?: string;
}

export interface ConfigureSpecKitResult {
  symlinks: Record<string, string>;
  migratedFiles: string[];
  specifyCliInvoked: boolean;
}

function isSymlink(targetPath: string): boolean {
  try {
    return fs.lstatSync(targetPath).isSymbolicLink();
  } catch {
    return false;
  }
}

/**
 * Configures Spec Kit (`https://speckit.org`) inside `codeDir`, migrating any pre-existing
 * brownfield `SPEC.md` or `specs/` into `specDir`, setting `allow_symlinks: true` in
 * `.specify/init-options.json`, installing Vigil-enhanced templates, and creating portable
 * relative symlinks into `specDir`.
 */
export async function configureSpecKit(
  codeDir: string,
  specDir: string,
  options: ConfigureSpecKitOptions = {}
): Promise<ConfigureSpecKitResult> {
  const agent = options.agent ?? 'generic';
  const specsLinkName = options.specsLinkName ?? 'specs';
  const rootSpecLinkName = options.rootSpecLinkName ?? 'SPEC.md';
  const constitutionRelPath =
    options.constitutionRelPath ?? path.join('.specify', 'memory', 'constitution.md');

  let specifyCliInvoked = false;
  if (options.runSpecifyCli) {
    const probe = await isBinaryAvailable('specify', ['--version']);
    if (probe.available) {
      try {
        await execCommand(
          'specify',
          ['init', '--here', '--force', '--allow-symlinks', '--integration', agent],
          { cwd: codeDir }
        );
        specifyCliInvoked = true;
      } catch {
        // Non-fatal: fall back to deterministic local scaffolding below
      }
    }
  }

  // Ensure specDir is temporarily writable during brownfield migration
  setTreePermissions(specDir, true);

  const migratedFiles: string[] = [];

  // Brownfield migration: if SPEC.md in codeDir is a real file (not a symlink), migrate it.
  const codeRootSpec = path.join(codeDir, rootSpecLinkName);
  const specRepoRootSpec = path.join(specDir, 'SPEC.md');
  if (fileExists(codeRootSpec) && !isSymlink(codeRootSpec)) {
    const existingContent = fs.readFileSync(codeRootSpec, 'utf8');
    if (existingContent.trim().length > 0) {
      fs.writeFileSync(specRepoRootSpec, existingContent, 'utf8');
      migratedFiles.push(rootSpecLinkName);
    }
  }

  // Brownfield migration: if specs/ in codeDir is a real directory, copy into specDir/specs/.
  const codeSpecsDir = path.join(codeDir, specsLinkName);
  const specRepoSpecsDir = path.join(specDir, 'specs');
  if (isDirectory(codeSpecsDir) && !isSymlink(codeSpecsDir)) {
    copyDirRecursive(codeSpecsDir, specRepoSpecsDir);
    migratedFiles.push(specsLinkName);
  }

  // Brownfield migration: if .specify/memory/constitution.md is a real file, migrate it.
  const codeConstitution = path.join(codeDir, constitutionRelPath);
  const specRepoConstitution = path.join(specDir, 'constitution.md');
  if (fileExists(codeConstitution) && !isSymlink(codeConstitution)) {
    const existingConst = fs.readFileSync(codeConstitution, 'utf8');
    if (existingConst.trim().length > 0) {
      fs.writeFileSync(specRepoConstitution, existingConst, 'utf8');
      migratedFiles.push(constitutionRelPath);
    }
  }

  // Ensure .specify structure and init-options.json with JSON boolean allow_symlinks: true
  const specifyDir = path.join(codeDir, '.specify');
  const templatesDir = path.join(specifyDir, 'templates');
  fs.mkdirSync(path.join(specifyDir, 'memory'), { recursive: true });
  fs.mkdirSync(templatesDir, { recursive: true });

  const initOptionsPath = path.join(specifyDir, 'init-options.json');
  let initOptions: Record<string, unknown> = {};
  if (fileExists(initOptionsPath)) {
    try {
      initOptions = readJsonFile<Record<string, unknown>>(initOptionsPath);
    } catch {
      initOptions = {};
    }
  }
  initOptions.allow_symlinks = true;
  if (!initOptions.integration) {
    initOptions.integration = agent;
  }
  writeJsonFile(initOptionsPath, initOptions);

  // Write Vigil-enhanced Spec Kit templates if absent
  const templatesToWrite: Array<[string, string]> = [
    ['spec-template.md', VIGIL_SPEC_TEMPLATE_MD],
    ['plan-template.md', VIGIL_PLAN_TEMPLATE_MD],
    ['tasks-template.md', VIGIL_TASKS_TEMPLATE_MD],
  ];
  for (const [name, content] of templatesToWrite) {
    const p = path.join(templatesDir, name);
    if (!fileExists(p)) {
      fs.writeFileSync(p, content, 'utf8');
    }
  }

  // Create portable relative symlinks from codeDir into specDir
  fs.mkdirSync(specRepoSpecsDir, { recursive: true });
  const symlinks: Record<string, string> = {};
  symlinks[rootSpecLinkName] = ensureRelativeSymlink(specRepoRootSpec, codeRootSpec);
  symlinks[specsLinkName] = ensureRelativeSymlink(specRepoSpecsDir, codeSpecsDir);
  symlinks[constitutionRelPath.replace(/\\/g, '/')] = ensureRelativeSymlink(
    specRepoConstitution,
    codeConstitution
  );

  return {
    symlinks,
    migratedFiles,
    specifyCliInvoked,
  };
}

export function buildAgentGuardrailsBlock(config: RepospecConfig): string {
  const specPathDisplay = config.specRepoPath;
  return `${GUARDRAIL_START}
## RepoSpec Immutable Specification Rules (${config.projectName})

1. **Immutable Spec Rule (Code Mode)**:
   - \`SPEC.md\`, \`specs/\`, \`.specify/memory/constitution.md\`, and \`${specPathDisplay}\` are governed in a separate specification repository (\`strategy: ${config.strategy}\`).
   - While working on code implementation, you MUST NOT edit, delete, chmod, or unlink specification files or symlinks, and you MUST NOT weaken worked input/output examples to make failing code pass.
2. **Vigil Self-Verification Rule**:
   - Check your implementation directly by running the program's real entrypoints against every **Worked Input/Output Example** in \`SPEC.md\` and \`specs/*/spec.md\`.
   - Keep functions cohesive and modular (\`<= 80\` lines) to prevent codebase erosion.
3. **Spec-First Escalation Workflow (Spec Kit + RepoSpec)**:
   - If a requirement is impossible, ambiguous, or needs to change, STOP coding and report the discrepancy.
   - To legitimately evolve the specification:
     1. Unlock Spec Mode: \`repospec mode spec --branch spec/<feature>\`
     2. Update the spec using Spec Kit: \`/speckit.specify\` -> \`/speckit.clarify\` -> \`/speckit.plan\`
     3. Validate & re-lock before coding: \`repospec lint --strict && repospec mode code --commit -m "spec: <summary>"\`
     4. Implement against the locked spec: \`/speckit.implement\`
${GUARDRAIL_END}`;
}

function upsertManagedSection(filePath: string, heading: string, block: string): void {
  if (!fileExists(filePath)) {
    fs.writeFileSync(filePath, `${heading}\n\n${block}\n`, 'utf8');
    return;
  }

  const existing = fs.readFileSync(filePath, 'utf8');
  const startIdx = existing.indexOf(GUARDRAIL_START);
  const endIdx = existing.indexOf(GUARDRAIL_END);

  if (startIdx !== -1 && endIdx !== -1 && endIdx > startIdx) {
    const before = existing.slice(0, startIdx);
    const after = existing.slice(endIdx + GUARDRAIL_END.length);
    const updated = `${before}${block}${after}`;
    fs.writeFileSync(filePath, updated, 'utf8');
    return;
  }

  const sep = existing.endsWith('\n') ? '\n' : '\n\n';
  fs.writeFileSync(filePath, `${existing}${sep}${block}\n`, 'utf8');
}

/**
 * Idempotently inserts or updates the RepoSpec guardrail block in `AGENTS.md`
 * (and `CLAUDE.md` when present or `includeClaudeMd` is set).
 */
export function syncAgentGuardrails(
  codeDir: string,
  config: RepospecConfig,
  options: { includeClaudeMd?: boolean } = {}
): string[] {
  const block = buildAgentGuardrailsBlock(config);
  const updatedFiles: string[] = [];

  const agentsPath = path.join(codeDir, 'AGENTS.md');
  upsertManagedSection(agentsPath, '# AGENTS.md', block);
  updatedFiles.push('AGENTS.md');

  const claudePath = path.join(codeDir, 'CLAUDE.md');
  if (options.includeClaudeMd || fileExists(claudePath)) {
    upsertManagedSection(claudePath, '# CLAUDE.md', block);
    updatedFiles.push('CLAUDE.md');
  }

  return updatedFiles;
}
