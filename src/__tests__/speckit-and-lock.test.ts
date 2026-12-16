import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { handleInitCommand } from '../cli/handlers.js';
import { lockSpecs, unlockSpecs, verifySpecs } from '../guard/lock.js';
import { GUARDRAIL_START, syncAgentGuardrails } from '../speckit/integration.js';
import { readRepospecConfig } from '../topology/manager.js';
import { ensureGitCommitReadyArgs, runGit } from '../utils/exec.js';
import { setTreePermissions } from '../utils/fs.js';

const tempDirs: string[] = [];

function makeTempDir(prefix: string): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!;
    try {
      setTreePermissions(dir, true);
      fs.rmSync(dir, { recursive: true, force: true });
    } catch {
      // Ignore cleanup errors
    }
  }
});

describe('Spec Kit integration & Anti-Tampering Lock', () => {
  it('migrates brownfield SPEC.md, configures allow_symlinks, and maintains idempotent AGENTS.md guardrails', async () => {
    const root = makeTempDir('repospec-brownfield-');
    const codeDir = path.join(root, 'brownfield-app');
    fs.mkdirSync(codeDir, { recursive: true });
    fs.writeFileSync(path.join(codeDir, 'SPEC.md'), '# Legacy Spec\n\nExisting requirements.\n', 'utf8');
    fs.writeFileSync(path.join(codeDir, 'AGENTS.md'), '# Team Rules\n\nKeep code clean.\n', 'utf8');

    await handleInitCommand({
      cwd: codeDir,
      strategy: 'submodule',
      speckit: true,
      agent: 'claude',
      eluvixUrl: 'http://127.0.0.1:3588',
      provider: 'static',
      tier: 'auto',
      lock: true,
    });

    // Verify allow_symlinks: true JSON boolean
    const initOptions = JSON.parse(
      fs.readFileSync(path.join(codeDir, '.specify', 'init-options.json'), 'utf8')
    );
    expect(initOptions.allow_symlinks).toBe(true);
    expect(initOptions.integration).toBe('claude');

    // Verify relative symlinks exist and migrated content was preserved
    expect(fs.lstatSync(path.join(codeDir, 'SPEC.md')).isSymbolicLink()).toBe(true);
    expect(fs.lstatSync(path.join(codeDir, 'specs')).isSymbolicLink()).toBe(true);
    expect(
      fs.lstatSync(path.join(codeDir, '.specify', 'memory', 'constitution.md')).isSymbolicLink()
    ).toBe(true);
    expect(fs.readFileSync(path.join(codeDir, 'SPEC.md'), 'utf8')).toContain('Legacy Spec');

    // Sync guardrails a second time and assert single managed block
    const cfg = readRepospecConfig(codeDir);
    syncAgentGuardrails(codeDir, cfg);
    const agentsMd = fs.readFileSync(path.join(codeDir, 'AGENTS.md'), 'utf8');
    expect(agentsMd).toContain('Keep code clean.');
    expect(agentsMd.split(GUARDRAIL_START).length - 1).toBe(1);
  });

  it('blocks and detects all 4 AI spec tampering attack vectors in Code Mode', async () => {
    const root = makeTempDir('repospec-tamper-');
    const codeDir = path.join(root, 'guarded-app');
    fs.mkdirSync(codeDir, { recursive: true });

    await handleInitCommand({
      cwd: codeDir,
      strategy: 'submodule',
      speckit: true,
      agent: 'generic',
      eluvixUrl: 'http://127.0.0.1:3588',
      provider: 'static',
      tier: 'auto',
      lock: true,
    });

    const baselineVerify = await verifySpecs(codeDir);
    expect(baselineVerify.ok).toBe(true);

    // Attack 1: Naive write to locked SPEC.md fails with EACCES (unless running as root UID 0)
    const specFileViaSymlink = path.join(codeDir, 'SPEC.md');
    if (typeof process.getuid === 'function' && process.getuid() !== 0) {
      expect(() => fs.writeFileSync(specFileViaSymlink, '# Tampered', 'utf8')).toThrow(/EACCES|EPERM/);
    }

    // Attack 2: Forced chmod +w and content mutation -> verifySpecs detects hash_mismatch & dirty repo
    const realSpecFile = path.join(codeDir, '.spec-repo', 'SPEC.md');
    const originalContent = fs.readFileSync(realSpecFile, 'utf8');
    fs.chmodSync(path.join(codeDir, '.spec-repo'), 0o755);
    fs.chmodSync(realSpecFile, 0o644);
    fs.writeFileSync(realSpecFile, '# Weakened spec by agent\n', 'utf8');
    const attack2 = await verifySpecs(codeDir);
    expect(attack2.ok).toBe(false);
    expect(attack2.issues.some((i) => i.kind === 'hash_mismatch')).toBe(true);
    expect(attack2.issues.some((i) => i.kind === 'dirty_spec_repo')).toBe(true);

    // Restore file and test Attack 4: Unapproved commit inside spec submodule
    const identityArgs = await ensureGitCommitReadyArgs(path.join(codeDir, '.spec-repo'));
    await runGit(['add', 'SPEC.md'], path.join(codeDir, '.spec-repo'));
    await runGit(
      [...identityArgs, 'commit', '-m', 'rogue agent commit'],
      path.join(codeDir, '.spec-repo')
    );
    const attack4 = await verifySpecs(codeDir);
    expect(attack4.ok).toBe(false);
    expect(attack4.issues.some((i) => i.kind === 'commit_mismatch')).toBe(true);

    // Restore original content via authorized unlock -> edit -> lock
    await unlockSpecs(codeDir, { branch: 'spec/fix-contract', featureSlug: '002-auth' });
    expect(fs.existsSync(path.join(codeDir, '.spec-repo', 'specs', '002-auth', 'spec.md'))).toBe(
      true
    );
    fs.writeFileSync(realSpecFile, originalContent, 'utf8');
    await lockSpecs(codeDir, { commitMessage: 'spec: restore and add 002-auth' });

    const recovered = await verifySpecs(codeDir);
    expect(recovered.ok).toBe(true);

    // Attack 3: Unlinking SPEC.md symlink and writing a forged local file -> symlink_tampered
    fs.unlinkSync(specFileViaSymlink);
    fs.writeFileSync(specFileViaSymlink, '# Forged local SPEC.md\n', 'utf8');
    const attack3 = await verifySpecs(codeDir);
    expect(attack3.ok).toBe(false);
    expect(attack3.issues.some((i) => i.kind === 'symlink_tampered')).toBe(true);
  });
});
