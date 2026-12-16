import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

export function fileExists(targetPath: string): boolean {
  try {
    fs.lstatSync(targetPath);
    return true;
  } catch {
    return false;
  }
}

export function isDirectory(targetPath: string): boolean {
  try {
    return fs.statSync(targetPath).isDirectory();
  } catch {
    return false;
  }
}

export function readJsonFile<T>(filePath: string): T {
  const raw = fs.readFileSync(filePath, 'utf8');
  return JSON.parse(raw) as T;
}

export function writeJsonFile(filePath: string, data: unknown): void {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, `${JSON.stringify(data, null, 2)}\n`, 'utf8');
}

export function sha256File(filePath: string): { sha256: string; bytes: number } {
  const buf = fs.readFileSync(filePath);
  const sha256 = crypto.createHash('sha256').update(buf).digest('hex');
  return { sha256, bytes: buf.byteLength };
}

/**
 * Recursively walks a directory in deterministic POSIX path order, skipping `.git`
 * and optional extra directory names. Returns relative POSIX file paths.
 */
export function walkFiles(
  rootDir: string,
  options: { skipDirs?: Set<string> } = {}
): string[] {
  const skip = options.skipDirs ?? new Set(['.git']);
  const results: string[] = [];

  function visit(currentDir: string, relPrefix: string): void {
    const entries = fs.readdirSync(currentDir, { withFileTypes: true });
    entries.sort((a, b) => a.name.localeCompare(b.name));
    for (const entry of entries) {
      if (skip.has(entry.name)) continue;
      const absPath = path.join(currentDir, entry.name);
      const relPath = relPrefix ? `${relPrefix}/${entry.name}` : entry.name;
      if (entry.isSymbolicLink()) {
        // Do not traverse symlinks inside spec tree; record or skip cleanly.
        continue;
      }
      if (entry.isDirectory()) {
        visit(absPath, relPath);
      } else if (entry.isFile()) {
        results.push(relPath);
      }
    }
  }

  if (isDirectory(rootDir)) {
    visit(rootDir, '');
  }
  return results;
}

/**
 * Toggles OS-level read-only permissions across a spec repository working tree
 * while explicitly keeping `.git` writable so Git status/diff/commit checks succeed.
 */
export function setTreePermissions(rootDir: string, writable: boolean): void {
  if (!isDirectory(rootDir)) return;

  const dirsToLockBottomUp: string[] = [];

  function walkAndChmod(currentDir: string): void {
    // Ensure directory is temporarily traversable and writable before modifying children.
    try {
      fs.chmodSync(currentDir, 0o755);
    } catch {
      // Ignore permission errors on non-owned mounts
    }

    const entries = fs.readdirSync(currentDir, { withFileTypes: true });
    for (const entry of entries) {
      if (entry.name === '.git') continue;
      const absPath = path.join(currentDir, entry.name);
      if (entry.isSymbolicLink()) continue;
      if (entry.isDirectory()) {
        walkAndChmod(absPath);
      } else if (entry.isFile()) {
        const st = fs.statSync(absPath);
        const isExec = (st.mode & 0o111) !== 0;
        const targetMode = writable
          ? isExec
            ? 0o755
            : 0o644
          : isExec
            ? 0o555
            : 0o444;
        fs.chmodSync(absPath, targetMode);
      }
    }

    if (!writable) {
      dirsToLockBottomUp.push(currentDir);
    }
  }

  walkAndChmod(rootDir);

  if (!writable) {
    // Lock directories bottom-up (0o555) after all children have been locked,
    // except keep rootDir writable ONLY if `.git` lives inside it? Wait:
    // Git writes `.git/index.lock` inside `.git/`, NOT inside `rootDir` itself,
    // so locking `rootDir` to 0o555 still allows `git status` while blocking file
    // creation/deletion (`rm SPEC.md`) directly inside `rootDir`!
    for (const dir of dirsToLockBottomUp) {
      try {
        fs.chmodSync(dir, 0o555);
      } catch {
        // Best-effort
      }
    }
  }
}

/**
 * Creates a portable relative symbolic link at `linkAbsPath` pointing to `targetAbsPath`.
 * Returns the relative symlink target string stored in the link.
 */
export function ensureRelativeSymlink(targetAbsPath: string, linkAbsPath: string): string {
  const linkDir = path.dirname(linkAbsPath);
  fs.mkdirSync(linkDir, { recursive: true });
  const relTarget = path.relative(linkDir, targetAbsPath) || '.';

  try {
    const stat = fs.lstatSync(linkAbsPath);
    if (stat.isSymbolicLink()) {
      const currentTarget = fs.readlinkSync(linkAbsPath);
      if (currentTarget === relTarget) {
        return relTarget;
      }
      fs.unlinkSync(linkAbsPath);
    } else {
      fs.rmSync(linkAbsPath, { recursive: true, force: true });
    }
  } catch {
    // Link does not exist yet
  }

  const targetIsDir = isDirectory(targetAbsPath);
  fs.symlinkSync(relTarget, linkAbsPath, targetIsDir ? 'dir' : 'file');
  return relTarget;
}

/**
 * Resolves a project-relative or absolute path against a base directory.
 */
export function resolveAgainst(baseDir: string, maybeRelPath: string): string {
  return path.isAbsolute(maybeRelPath)
    ? path.normalize(maybeRelPath)
    : path.resolve(baseDir, maybeRelPath);
}

/**
 * Copies directory contents recursively, creating destination directories.
 */
export function copyDirRecursive(srcDir: string, destDir: string): void {
  if (!isDirectory(srcDir)) return;
  fs.mkdirSync(destDir, { recursive: true });
  for (const entry of fs.readdirSync(srcDir, { withFileTypes: true })) {
    if (entry.name === '.git') continue;
    const srcPath = path.join(srcDir, entry.name);
    const destPath = path.join(destDir, entry.name);
    if (entry.isDirectory()) {
      copyDirRecursive(srcPath, destPath);
    } else if (entry.isFile()) {
      fs.copyFileSync(srcPath, destPath);
    }
  }
}
