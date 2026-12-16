import fs from 'node:fs';
import path from 'node:path';
import { Document, parseDocument, YAMLMap, YAMLSeq } from 'yaml';
import type { RepospecConfig } from '../types.js';
import {
  ensureGitCommitReadyArgs,
  isLocalPathUrl,
  runGit,
} from '../utils/exec.js';
import {
  fileExists,
  isDirectory,
  readJsonFile,
  resolveAgainst,
  setTreePermissions,
  writeJsonFile,
} from '../utils/fs.js';

export const REPOSPEC_CONFIG_FILE = '.repospec.json';

export function buildDefaultSpecMd(projectName: string): string {
  return `# ${projectName} — System Specification

> **Governance Notice:** This specification lives in an isolated specification repository.
> In Code Mode, AI coding agents MUST treat this file as an immutable contract.
> To change behavior, switch to Spec Mode (\`repospec mode spec\`) and follow the Spec Kit workflow (\`/speckit.specify\` -> \`/speckit.clarify\` -> \`/speckit.plan\`).

## 1. Purpose & Scope

\`${projectName}\` implements the system behaviors, interfaces, and invariants defined below.
Every capability specifies measurable acceptance criteria and worked input/output examples so agents can self-verify directly against real entrypoints.

## 2. Core Capabilities & Requirements

1. **Deterministic Primary Behavior**: Entrypoints produce predictable, schema-valid outputs for valid inputs and exit non-zero with clear error messages for invalid inputs.
2. **Boundary & Security Guarantees**: External inputs are validated before processing; secrets and sensitive data are never leaked in logs or outputs.
3. **Contract Stability**: Public CLI commands, HTTP endpoints, and exported functions preserve documented signatures and status codes.

## 3. Worked Input/Output Examples

### Example 1: Primary Health / Baseline Invocation
**Command / Input:**
\`\`\`bash
# Replace with project entrypoint command
echo '{"status":"ok"}'
\`\`\`
**Expected Output:**
\`\`\`json
{"status":"ok"}
\`\`\`
Exit code: \`0\`.

### Example 2: Invalid Input Rejection
**Command / Input:**
\`\`\`bash
# Invalid or missing required argument returns non-zero exit status
test -n ""
\`\`\`
**Expected Output:**
Exit code: \`1\` (non-zero) with a descriptive validation error on \`stderr\`.

## 4. Edge & Error Cases

- Missing or malformed configuration files fail closed with a clear diagnostic message.
- Boundary inputs (empty payloads, missing required fields) are rejected before side effects occur.

## 5. Anti-Erosion & Module Boundaries

- Keep functions small, cohesive, and single-purpose (target \`<= 80\` lines per function).
- Separate pure domain logic from I/O, network, and CLI presentation layers.
`;
}

export function buildDefaultConstitutionMd(projectName: string): string {
  return `# ${projectName} — Engineering & Spec Governance Constitution

## 1. Immutable Specification Principle

1. Specifications (\`SPEC.md\`, \`specs/\`, and \`constitution.md\`) are governed in a separate Git repository with independent access control.
2. Coding agents operating in **Code Mode** MUST NEVER modify specification files, delete or replace Spec Kit symlinks, or relax worked acceptance examples to make failing code pass.
3. If an agent discovers an impossibility or contradiction in the spec, it MUST halt implementation and report the discrepancy so a human (or Spec Mode workflow) can update the spec explicitly.

## 2. Anti-Erosion & Modularity Thresholds

- Avoid accumulating complexity into monolithic god-functions (target max function length \`<= 80\` lines, p95 \`<= 50\` lines, codebase erosion score \`< 0.55\`).
- Extract shared helpers rather than duplicating validation, parsing, or formatting logic.
- Every public entrypoint MUST preserve backward-compatible contracts unless a versioned spec change explicitly supersedes it.

## 3. Verification Principle (Vigil SOC Standard)

- Specifications MUST include concrete **Worked Input/Output Examples** with exact commands/requests and expected outputs/exit codes.
- Implementation tasks MUST verify real entrypoints against every worked example before marking work complete.
`;
}

export function buildDefaultFeatureSpecMd(projectName: string): string {
  return `# Feature 001: ${projectName} Baseline Contract

## Overview

Baseline Spec Kit feature specification for \`${projectName}\`, establishing the initial verifiable contract and worked I/O examples.

## User Stories

- As a maintainer, I want a versioned, tamper-protected baseline specification so AI agents implement exact behavior without drifting or altering requirements.

## Functional Requirements

- **FR-001**: System entrypoints MUST execute deterministically against documented inputs.
- **FR-002**: Invalid inputs MUST fail cleanly with non-zero status or structured error responses.

## Worked Input/Output Examples

### Example 1: Baseline Success Case
**Input:**
\`\`\`bash
# Run primary command or health check
printf "ok\\n"
\`\`\`
**Expected Output:**
\`\`\`text
ok
\`\`\`
Exit code: \`0\`.

### Example 2: Validation Failure Case
**Input:**
\`\`\`bash
# Missing required input fails cleanly
false
\`\`\`
**Expected Output:**
Exit code: \`1\` with actionable error message.

## Edge & Error Cases

- Unreadable or missing workspace files return structured errors without partial writes.

## Module Boundaries

- Core business logic remains decoupled from CLI/HTTP transport adapters.
`;
}

export function buildDefaultCodeowners(): string {
  return `# Enforce separate review authority over specifications.
# Replace @spec-owners with your team or specification maintainers handle.
* @spec-owners
`;
}

export function buildDefaultGovernanceMd(projectName: string): string {
  return `# Specification Repository Governance for ${projectName}

This repository holds the authoritative specifications for **${projectName}**. Separating specs from implementation code eliminates AI reward-hacking (where an agent weakens \`SPEC.md\` or tests to claim success).

## Recommended Access Controls

1. **Branch Protection on \`main\`**:
   - Require pull request reviews before merging.
   - Require \`CODEOWNERS\` approval (\`CODEOWNERS\` is pre-populated in this repo).
   - Restrict push access to human maintainers and dedicated Spec Mode workflows.
2. **Least-Privilege CI & Agent Tokens**:
   - Coding agents running in Code Mode should receive **read-only** deploy keys or fine-grained tokens for this repository.
   - Pull requests in the code repository should run \`repospec verify\` and \`repospec lint --strict\` via GitHub Actions.
3. **Spec Evolution Workflow**:
   - Unlock locally with \`repospec mode spec --branch spec/my-change\`.
   - Update specs using Spec Kit (\`/speckit.specify\`, \`/speckit.clarify\`, \`/speckit.plan\`).
   - Re-lock with \`repospec mode code --commit -m "spec: update contract"\` before running \`/speckit.implement\`.
`;
}

export async function ensureGitRepo(dir: string): Promise<void> {
  if (isDirectory(path.join(dir, '.git')) || fileExists(path.join(dir, '.git'))) {
    return;
  }
  fs.mkdirSync(dir, { recursive: true });
  try {
    await runGit(['init', '-b', 'main'], dir);
  } catch {
    await runGit(['init'], dir);
    await runGit(['symbolic-ref', 'HEAD', 'refs/heads/main'], dir);
  }
}

export async function hasGitHead(dir: string): Promise<boolean> {
  try {
    await runGit(['rev-parse', '--verify', 'HEAD'], dir);
    return true;
  } catch {
    return false;
  }
}

export interface ScaffoldSpecRepoOptions {
  projectName: string;
  initialSpecMd?: string;
  initialConstitutionMd?: string;
  initialFeatureSpecMd?: string;
  force?: boolean;
}

/**
 * Creates or initializes a dedicated Git specification repository with `SPEC.md`,
 * `constitution.md`, `specs/001-baseline/spec.md`, `CODEOWNERS`, and `GOVERNANCE.md`.
 */
export async function scaffoldSpecRepository(
  specDir: string,
  options: ScaffoldSpecRepoOptions
): Promise<{ createdFiles: string[]; commitSha: string }> {
  fs.mkdirSync(specDir, { recursive: true });
  setTreePermissions(specDir, true);
  await ensureGitRepo(specDir);

  const filesToWrite: Array<[string, string]> = [
    ['SPEC.md', options.initialSpecMd ?? buildDefaultSpecMd(options.projectName)],
    [
      'constitution.md',
      options.initialConstitutionMd ?? buildDefaultConstitutionMd(options.projectName),
    ],
    [
      path.join('specs', '001-baseline', 'spec.md'),
      options.initialFeatureSpecMd ?? buildDefaultFeatureSpecMd(options.projectName),
    ],
    ['CODEOWNERS', buildDefaultCodeowners()],
    ['GOVERNANCE.md', buildDefaultGovernanceMd(options.projectName)],
  ];

  const createdFiles: string[] = [];
  for (const [relPath, content] of filesToWrite) {
    const absPath = path.join(specDir, relPath);
    if (options.force || !fileExists(absPath)) {
      fs.mkdirSync(path.dirname(absPath), { recursive: true });
      fs.writeFileSync(absPath, content, 'utf8');
      createdFiles.push(relPath);
    }
  }

  const headExists = await hasGitHead(specDir);
  const statusRes = await runGit(['status', '--porcelain'], specDir);
  if (!headExists || statusRes.stdout.trim().length > 0) {
    await runGit(['add', '-A'], specDir);
    const afterStage = await runGit(['status', '--porcelain'], specDir);
    if (afterStage.stdout.trim().length > 0 || !headExists) {
      const identityArgs = await ensureGitCommitReadyArgs(specDir);
      await runGit(
        [
          ...identityArgs,
          'commit',
          '--allow-empty',
          '-m',
          headExists
            ? 'chore(spec): update baseline specification files'
            : 'chore(spec): initialize tamper-isolated specification repository',
        ],
        specDir
      );
    }
  }

  const revRes = await runGit(['rev-parse', 'HEAD'], specDir);
  return {
    createdFiles,
    commitSha: revRes.stdout.trim(),
  };
}

/**
 * Mounts an existing spec repository into `workspaceDir` at `specSubpath` via `git submodule`.
 * Automatically passes `-c protocol.file.allow=always` when the source is a local path.
 */
export async function mountWithSubmodule(
  workspaceDir: string,
  specSourceUrlOrPath: string,
  specSubpath: string = '.spec-repo'
): Promise<{ specDir: string; alreadyMounted: boolean }> {
  await ensureGitRepo(workspaceDir);
  const normalizedSubpath = specSubpath.replace(/\\/g, '/').replace(/\/+$/, '');
  const targetAbs = path.resolve(workspaceDir, normalizedSubpath);

  if (fileExists(path.join(workspaceDir, '.gitmodules')) && isDirectory(targetAbs)) {
    try {
      const status = await runGit(['submodule', 'status', normalizedSubpath], workspaceDir);
      if (status.stdout.trim().length > 0) {
        return { specDir: targetAbs, alreadyMounted: true };
      }
    } catch {
      // Fall through to mount
    }
  }

  const prefixArgs = isLocalPathUrl(specSourceUrlOrPath)
    ? ['-c', 'protocol.file.allow=always']
    : [];

  await runGit(
    [...prefixArgs, 'submodule', 'add', '--force', specSourceUrlOrPath, normalizedSubpath],
    workspaceDir
  );
  return { specDir: targetAbs, alreadyMounted: false };
}

export interface MountWithMetaOptions {
  specRepoUrlOrPath: string;
  specPath: string;
  codeRepoUrlOrPath: string;
  codePath: string;
  projectName: string;
}

/**
 * Creates or updates a `gitkb/meta` `.meta.yaml` workspace manifest while preserving
 * existing YAML comments and unrelated project entries.
 */
export function mountWithMeta(
  workspaceDir: string,
  options: MountWithMetaOptions
): { metaFilePath: string } {
  fs.mkdirSync(workspaceDir, { recursive: true });
  const metaFilePath = path.join(workspaceDir, '.meta.yaml');

  let doc: Document;
  if (fileExists(metaFilePath)) {
    const raw = fs.readFileSync(metaFilePath, 'utf8');
    doc = parseDocument(raw);
  } else {
    doc = new Document({
      projects: {},
      ignore: ['node_modules/', 'dist/'],
    });
    doc.commentBefore =
      ' Managed by repospec for gitkb/meta (https://github.com/gitkb/meta).\n' +
      ' Run agent/code commands scoped to code only: meta --tag code exec -- <cmd>';
  }

  const rawProjects = doc.get('projects', true);
  let projectsNode: YAMLMap;
  if (rawProjects instanceof YAMLMap) {
    projectsNode = rawProjects;
  } else {
    projectsNode = doc.createNode({}) as YAMLMap;
    doc.set('projects', projectsNode);
  }

  const specEntry = doc.createNode({
    repo: options.specRepoUrlOrPath,
    path: options.specPath,
    tags: ['spec', 'protected', 'readonly-for-agents'],
    provides: ['specification'],
  });
  projectsNode.set('spec', specEntry);

  const codeKey = options.projectName || 'app';
  const existingCode = projectsNode.get(codeKey, true);
  if (!existingCode) {
    const codeEntry = doc.createNode({
      repo: options.codeRepoUrlOrPath,
      path: options.codePath,
      tags: ['code', 'implementation'],
      depends_on: ['spec'],
    });
    projectsNode.set(codeKey, codeEntry);
  }

  let ignoreNode = doc.get('ignore', true);
  if (!(ignoreNode instanceof YAMLSeq)) {
    ignoreNode = doc.createNode(['node_modules/', 'dist/']) as YAMLSeq;
    doc.set('ignore', ignoreNode);
  }

  fs.writeFileSync(metaFilePath, doc.toString(), 'utf8');
  return { metaFilePath };
}

export function getRepospecConfigPath(workspaceDir: string): string {
  return path.join(workspaceDir, REPOSPEC_CONFIG_FILE);
}

export function writeRepospecConfig(workspaceDir: string, config: RepospecConfig): string {
  const configPath = getRepospecConfigPath(workspaceDir);
  writeJsonFile(configPath, config);
  return configPath;
}

export function readRepospecConfig(workspaceDir: string): RepospecConfig {
  const configPath = getRepospecConfigPath(workspaceDir);
  if (!fileExists(configPath)) {
    throw new Error(
      `No ${REPOSPEC_CONFIG_FILE} found in "${workspaceDir}". Run "repospec init" first.`
    );
  }
  return readJsonFile<RepospecConfig>(configPath);
}

/**
 * Resolves `codeRepoPath` and `specRepoPath` from `.repospec.json` relative to `workspaceDir`.
 */
export function resolveWorkspacePaths(workspaceDir: string): {
  config: RepospecConfig;
  codeDir: string;
  specDir: string;
  manifestPath: string;
} {
  const config = readRepospecConfig(workspaceDir);
  const codeDir = resolveAgainst(workspaceDir, config.codeRepoPath);
  const specDir = resolveAgainst(workspaceDir, config.specRepoPath);
  const manifestPath = resolveAgainst(codeDir, config.lock.manifestFile);
  return { config, codeDir, specDir, manifestPath };
}
