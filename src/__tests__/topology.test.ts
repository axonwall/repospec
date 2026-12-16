import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { parseDocument } from 'yaml';
import { handleInitCommand } from '../cli/handlers.js';
import { mountWithMeta } from '../topology/manager.js';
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

describe('Topology Manager (submodule & gitkb/meta)', () => {
  it('scaffolds and mounts an isolated spec repo via git submodule', async () => {
    const root = makeTempDir('repospec-submod-');
    const codeDir = path.join(root, 'my-service');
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
      hooks: true,
      ci: true,
    });

    expect(fs.existsSync(path.join(codeDir, '.repospec.json'))).toBe(true);
    expect(fs.existsSync(path.join(codeDir, '.gitmodules'))).toBe(true);
    expect(fs.existsSync(path.join(codeDir, '.spec-repo', 'CODEOWNERS'))).toBe(true);
    expect(fs.existsSync(path.join(codeDir, '.spec-repo', 'GOVERNANCE.md'))).toBe(true);
    expect(fs.existsSync(path.join(codeDir, '.git', 'hooks', 'pre-commit'))).toBe(true);
    expect(fs.existsSync(path.join(codeDir, '.github', 'workflows', 'repospec-verify.yml'))).toBe(
      true
    );

    const gitmodules = fs.readFileSync(path.join(codeDir, '.gitmodules'), 'utf8');
    expect(gitmodules).toContain('.spec-repo');
  });

  it('creates .meta.yaml for gitkb/meta and preserves existing comments & projects', async () => {
    const workspaceDir = makeTempDir('repospec-meta-');
    const existingMeta = `# Existing team comment must survive\nprojects:\n  shared-lib: git@github.com:org/shared-lib.git\n`;
    fs.writeFileSync(path.join(workspaceDir, '.meta.yaml'), existingMeta, 'utf8');

    mountWithMeta(workspaceDir, {
      specRepoUrlOrPath: 'git@github.com:org/my-app-spec.git',
      specPath: 'spec',
      codeRepoUrlOrPath: 'git@github.com:org/my-app.git',
      codePath: 'app',
      projectName: 'my-app',
    });

    const updatedRaw = fs.readFileSync(path.join(workspaceDir, '.meta.yaml'), 'utf8');
    expect(updatedRaw).toContain('# Existing team comment must survive');

    const doc = parseDocument(updatedRaw);
    const parsed = doc.toJSON() as {
      projects: Record<string, any>;
    };
    expect(parsed.projects['shared-lib']).toBe('git@github.com:org/shared-lib.git');
    expect(parsed.projects.spec.repo).toBe('git@github.com:org/my-app-spec.git');
    expect(parsed.projects.spec.tags).toEqual(['spec', 'protected', 'readonly-for-agents']);
    expect(parsed.projects.spec.provides).toEqual(['specification']);
    expect(parsed.projects['my-app'].tags).toEqual(['code', 'implementation']);
    expect(parsed.projects['my-app'].depends_on).toEqual(['spec']);
  });
});
