import fs from 'node:fs';
import path from 'node:path';
import type {
  RepospecConfig,
  SpecFileEntry,
  SpecManifest,
  VerificationIssue,
  VerificationResult,
  WorkflowMode,
} from '../types.js';
import { ensureGitCommitReadyArgs, runGit } from '../utils/exec.js';
import {
  fileExists,
  isDirectory,
  readJsonFile,
  setTreePermissions,
  sha256File,
  walkFiles,
  writeJsonFile,
} from '../utils/fs.js';
import { resolveWorkspacePaths } from '../topology/manager.js';
import { VIGIL_SPEC_TEMPLATE_MD } from '../speckit/integration.js';

export async function getSpecCommitSha(specDir: string): Promise<string | null> {
  try {
    const res = await runGit(['rev-parse', 'HEAD'], specDir);
    const sha = res.stdout.trim();
    return sha || null;
  } catch {
    return null;
  }
}

export function expectedSymlinksForConfig(
  codeDir: string,
  specDir: string,
  config: RepospecConfig
): Record<string, string> {
  if (!config.speckit.enabled) return {};
  const map: Array<[string, string]> = [
    [config.speckit.rootSpecLink, path.join(specDir, 'SPEC.md')],
    [config.speckit.specsLink, path.join(specDir, 'specs')],
    [config.speckit.constitutionLink, path.join(specDir, 'constitution.md')],
  ];
  const out: Record<string, string> = {};
  for (const [linkRel, targetAbs] of map) {
    const linkAbs = path.resolve(codeDir, linkRel);
    out[linkRel.replace(/\\/g, '/')] = path.relative(path.dirname(linkAbs), targetAbs) || '.';
  }
  return out;
}

/**
 * Computes a deterministic SHA-256 manifest + Git commit SHA + expected Spec Kit symlinks.
 */
export async function computeSpecManifest(
  codeDir: string,
  specDir: string,
  config: RepospecConfig,
  mode: WorkflowMode
): Promise<SpecManifest> {
  const specCommitSha = await getSpecCommitSha(specDir);
  const relFiles = walkFiles(specDir);
  const files: Record<string, SpecFileEntry> = {};
  for (const rel of relFiles) {
    files[rel] = sha256File(path.join(specDir, rel));
  }

  return {
    version: 1,
    generatedAt: new Date().toISOString(),
    mode,
    specCommitSha,
    files,
    symlinks: expectedSymlinksForConfig(codeDir, specDir, config),
  };
}

export interface LockSpecsOptions {
  commitMessage?: string;
}

/**
 * Seals the spec repository for Code Mode: optionally commits pending spec edits,
 * writes `.repospec.lock.json` (`mode: "code"`), and applies OS read-only permissions (`0o444`/`0o555`).
 */
export async function lockSpecs(
  workspaceDir: string,
  options: LockSpecsOptions = {}
): Promise<SpecManifest> {
  const { config, codeDir, specDir, manifestPath } = resolveWorkspacePaths(workspaceDir);

  if (options.commitMessage) {
    setTreePermissions(specDir, true);
    const status = await runGit(['status', '--porcelain'], specDir);
    if (status.stdout.trim().length > 0) {
      await runGit(['add', '-A'], specDir);
      const identityArgs = await ensureGitCommitReadyArgs(specDir);
      await runGit([...identityArgs, 'commit', '-m', options.commitMessage], specDir);
    }
  }

  const manifest = await computeSpecManifest(codeDir, specDir, config, 'code');
  writeJsonFile(manifestPath, manifest);

  if (config.lock.readOnlyInCodeMode) {
    setTreePermissions(specDir, false);
  }

  return manifest;
}

export interface UnlockSpecsOptions {
  branch?: string;
  featureSlug?: string;
}

/**
 * Unlocks the spec repository for Spec Mode (`u+w`), optionally checks out/creates a
 * spec branch and scaffolds a new Spec Kit feature spec under `specs/<featureSlug>/spec.md`.
 */
export async function unlockSpecs(
  workspaceDir: string,
  options: UnlockSpecsOptions = {}
): Promise<{ branch?: string; featureSpecPath?: string; manifest: SpecManifest }> {
  const { config, codeDir, specDir, manifestPath } = resolveWorkspacePaths(workspaceDir);

  setTreePermissions(specDir, true);

  let activeBranch: string | undefined;
  if (options.branch) {
    try {
      await runGit(['rev-parse', '--verify', options.branch], specDir);
      await runGit(['checkout', options.branch], specDir);
    } catch {
      await runGit(['checkout', '-b', options.branch], specDir);
    }
    activeBranch = options.branch;
  }

  let featureSpecPath: string | undefined;
  if (options.featureSlug) {
    const cleanSlug = options.featureSlug.replace(/[^a-zA-Z0-9._-]/g, '-');
    const featureDir = path.join(specDir, 'specs', cleanSlug);
    fs.mkdirSync(featureDir, { recursive: true });
    featureSpecPath = path.join(featureDir, 'spec.md');

    if (!fileExists(featureSpecPath)) {
      const customTemplate = path.join(codeDir, '.specify', 'templates', 'spec-template.md');
      const template = fileExists(customTemplate)
        ? fs.readFileSync(customTemplate, 'utf8')
        : VIGIL_SPEC_TEMPLATE_MD;
      fs.writeFileSync(
        featureSpecPath,
        template.replace(/\[Feature Title\]/g, cleanSlug).replace(/\[NNN\]/g, cleanSlug.slice(0, 3)),
        'utf8'
      );
    }

    const featureJsonPath = path.join(codeDir, '.specify', 'feature.json');
    writeJsonFile(featureJsonPath, {
      feature: cleanSlug,
      specFile: path.posix.join('specs', cleanSlug, 'spec.md'),
      updatedAt: new Date().toISOString(),
    });
  }

  const manifest = await computeSpecManifest(codeDir, specDir, config, 'spec');
  writeJsonFile(manifestPath, manifest);

  return {
    branch: activeBranch,
    featureSpecPath,
    manifest,
  };
}

function isPathInside(parentReal: string, childReal: string): boolean {
  const normalizedParent = parentReal.endsWith(path.sep) ? parentReal : `${parentReal}${path.sep}`;
  return childReal === parentReal || childReal.startsWith(normalizedParent);
}

/**
 * Verifies specification integrity against `.repospec.lock.json`:
 * - Confirms mode is `'code'` (unless `allowSpecMode: true`)
 * - Confirms spec repo working tree is clean (`git status --porcelain` empty)
 * - Confirms spec repo `HEAD` commit matches `manifest.specCommitSha`
 * - Confirms every file SHA-256 matches `manifest.files` (no modified, missing, or unexpected files)
 * - Confirms every Spec Kit symlink is still a real symlink resolving inside `specDir`
 */
export async function verifySpecs(
  workspaceDir: string,
  options: { allowSpecMode?: boolean } = {}
): Promise<VerificationResult> {
  const { config, codeDir, specDir, manifestPath } = resolveWorkspacePaths(workspaceDir);
  const issues: VerificationIssue[] = [];

  if (!fileExists(manifestPath)) {
    issues.push({
      kind: 'missing_manifest',
      path: config.lock.manifestFile,
      message: `Missing lock manifest "${config.lock.manifestFile}". Run "repospec lock" first.`,
    });
    return {
      ok: false,
      mode: 'unknown',
      specRepoPath: config.specRepoPath,
      specCommitSha: await getSpecCommitSha(specDir),
      checkedFiles: 0,
      checkedSymlinks: 0,
      issues,
    };
  }

  const manifest = readJsonFile<SpecManifest>(manifestPath);

  if (manifest.mode !== 'code' && !options.allowSpecMode) {
    issues.push({
      kind: 'unlocked_mode',
      message:
        'Workspace is currently unlocked in "spec" mode. Run "repospec mode code --commit" before coding or committing.',
    });
  }

  // Check Git working tree cleanliness inside specDir
  try {
    const statusRes = await runGit(['status', '--porcelain'], specDir);
    if (statusRes.stdout.trim().length > 0) {
      issues.push({
        kind: 'dirty_spec_repo',
        path: config.specRepoPath,
        message: `Specification repository has uncommitted changes:\n${statusRes.stdout.trim()}`,
      });
    }
  } catch (err: any) {
    issues.push({
      kind: 'dirty_spec_repo',
      path: config.specRepoPath,
      message: `Failed to inspect git status in spec repo: ${err?.message ?? String(err)}`,
    });
  }

  // Check pinned commit SHA
  const actualCommitSha = await getSpecCommitSha(specDir);
  if (manifest.specCommitSha && actualCommitSha !== manifest.specCommitSha) {
    issues.push({
      kind: 'commit_mismatch',
      path: config.specRepoPath,
      message: `Spec repo HEAD (${actualCommitSha ?? 'none'}) does not match locked commit (${manifest.specCommitSha}).`,
    });
  }

  // Check SHA-256 of every file in specDir
  const actualFiles = walkFiles(specDir);
  const actualSet = new Set(actualFiles);
  let checkedFiles = 0;

  for (const [relPath, expectedEntry] of Object.entries(manifest.files)) {
    checkedFiles++;
    if (!actualSet.has(relPath)) {
      issues.push({
        kind: 'missing_file',
        path: relPath,
        message: `Locked specification file "${relPath}" is missing.`,
      });
      continue;
    }
    const actualHash = sha256File(path.join(specDir, relPath));
    if (actualHash.sha256 !== expectedEntry.sha256) {
      issues.push({
        kind: 'hash_mismatch',
        path: relPath,
        message: `SHA-256 mismatch on "${relPath}" (expected ${expectedEntry.sha256.slice(0, 12)}, got ${actualHash.sha256.slice(0, 12)}).`,
      });
    }
  }

  for (const relPath of actualFiles) {
    if (!Object.prototype.hasOwnProperty.call(manifest.files, relPath)) {
      issues.push({
        kind: 'unexpected_file',
        path: relPath,
        message: `Unexpected unapproved file "${relPath}" added inside specification repository.`,
      });
    }
  }

  // Verify Spec Kit symlinks have not been unlinked or replaced with local regular files
  let checkedSymlinks = 0;
  let specDirReal: string | null = null;
  try {
    specDirReal = fs.realpathSync(specDir);
  } catch {
    specDirReal = null;
  }

  for (const [linkRel, expectedTarget] of Object.entries(manifest.symlinks)) {
    checkedSymlinks++;
    const linkAbs = path.resolve(codeDir, linkRel);
    let stat: fs.Stats;
    try {
      stat = fs.lstatSync(linkAbs);
    } catch {
      issues.push({
        kind: 'symlink_tampered',
        path: linkRel,
        message: `Required Spec Kit symlink "${linkRel}" is missing.`,
      });
      continue;
    }

    if (!stat.isSymbolicLink()) {
      issues.push({
        kind: 'symlink_tampered',
        path: linkRel,
        message: `"${linkRel}" was replaced with a regular file/directory instead of a symlink into "${config.specRepoPath}".`,
      });
      continue;
    }

    const actualRawTarget = fs.readlinkSync(linkAbs);
    if (actualRawTarget !== expectedTarget) {
      issues.push({
        kind: 'symlink_tampered',
        path: linkRel,
        message: `Symlink "${linkRel}" points to "${actualRawTarget}" instead of "${expectedTarget}".`,
      });
      continue;
    }

    if (specDirReal) {
      try {
        const resolved = fs.realpathSync(linkAbs);
        if (!isPathInside(specDirReal, resolved)) {
          issues.push({
            kind: 'symlink_tampered',
            path: linkRel,
            message: `Symlink "${linkRel}" escapes spec repo boundary (resolved to "${resolved}").`,
          });
        }
      } catch {
        issues.push({
          kind: 'symlink_tampered',
          path: linkRel,
          message: `Symlink "${linkRel}" is broken (target does not exist).`,
        });
      }
    }
  }

  return {
    ok: issues.length === 0,
    mode: manifest.mode,
    specRepoPath: config.specRepoPath,
    specCommitSha: actualCommitSha,
    checkedFiles,
    checkedSymlinks,
    issues,
  };
}

const HOOK_START = '# repospec-hook:start';
const HOOK_END = '# repospec-hook:end';

/**
 * Installs a Git pre-commit hook in `codeDir` that runs `repospec verify` so unapproved
 * spec edits or unlocked spec mode cannot be committed accidentally.
 */
export async function installGitHook(codeDir: string): Promise<string> {
  let hooksDir = path.join(codeDir, '.git', 'hooks');
  try {
    const res = await runGit(['rev-parse', '--git-path', 'hooks'], codeDir);
    const relOrAbs = res.stdout.trim();
    if (relOrAbs) {
      hooksDir = path.isAbsolute(relOrAbs) ? relOrAbs : path.resolve(codeDir, relOrAbs);
    }
  } catch {
    // Fallback to .git/hooks
  }

  fs.mkdirSync(hooksDir, { recursive: true });
  const preCommitPath = path.join(hooksDir, 'pre-commit');

  const hookBlock = `${HOOK_START}
if command -v repospec >/dev/null 2>&1; then
  repospec verify
elif [ -x "./node_modules/.bin/repospec" ]; then
  ./node_modules/.bin/repospec verify
elif [ -f "./dist/cli.js" ]; then
  node ./dist/cli.js verify
fi
${HOOK_END}`;

  if (!fileExists(preCommitPath)) {
    fs.writeFileSync(preCommitPath, `#!/usr/bin/env sh\nset -e\n\n${hookBlock}\n`, 'utf8');
  } else {
    const existing = fs.readFileSync(preCommitPath, 'utf8');
    const s = existing.indexOf(HOOK_START);
    const e = existing.indexOf(HOOK_END);
    if (s !== -1 && e !== -1 && e > s) {
      const updated = `${existing.slice(0, s)}${hookBlock}${existing.slice(e + HOOK_END.length)}`;
      fs.writeFileSync(preCommitPath, updated, 'utf8');
    } else {
      const sep = existing.endsWith('\n') ? '\n' : '\n\n';
      fs.writeFileSync(preCommitPath, `${existing}${sep}${hookBlock}\n`, 'utf8');
    }
  }

  fs.chmodSync(preCommitPath, 0o755);
  return preCommitPath;
}

/**
 * Generates `.github/workflows/repospec-verify.yml` to enforce spec tamper checks and
 * Vigil Spec Quality linting on every pull request.
 */
export function generateGithubWorkflow(codeDir: string): string {
  const workflowDir = path.join(codeDir, '.github', 'workflows');
  fs.mkdirSync(workflowDir, { recursive: true });
  const workflowPath = path.join(workflowDir, 'repospec-verify.yml');

  const yamlContent = `name: RepoSpec Integrity & Quality Gate

on:
  pull_request:
  push:
    branches: [main]

jobs:
  verify-spec-integrity:
    runs-on: ubuntu-latest
    steps:
      - name: Checkout repository with spec submodule
        uses: actions/checkout@v4
        with:
          submodules: recursive

      - name: Setup Node.js
        uses: actions/setup-node@v4
        with:
          node-version: "22"

      - name: Install repospec
        run: npm install -g repospec || true

      - name: Verify spec lock and symlink integrity
        run: repospec verify

      - name: Lint spec readiness and codebase erosion
        run: repospec lint SPEC.md --strict
`;

  fs.writeFileSync(workflowPath, yamlContent, 'utf8');
  return workflowPath;
}
