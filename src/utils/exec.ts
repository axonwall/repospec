import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

export interface ExecOptions {
  cwd?: string;
  env?: NodeJS.ProcessEnv;
  timeoutMs?: number;
}

export interface ExecResult {
  stdout: string;
  stderr: string;
}

export class CommandExecutionError extends Error {
  readonly bin: string;
  readonly args: string[];
  readonly exitCode: number | string | null;
  readonly stdout: string;
  readonly stderr: string;

  constructor(
    bin: string,
    args: string[],
    exitCode: number | string | null,
    stdout: string,
    stderr: string,
    cause?: unknown
  ) {
    const details = stderr.trim() || stdout.trim() || `exit code ${String(exitCode)}`;
    super(`Command "${bin} ${args.join(' ')}" failed: ${details}`);
    this.name = 'CommandExecutionError';
    this.bin = bin;
    this.args = args;
    this.exitCode = exitCode;
    this.stdout = stdout;
    this.stderr = stderr;
    if (cause !== undefined) {
      this.cause = cause;
    }
  }
}

/**
 * Executes a binary directly without invoking a shell (`shell: false`).
 */
export async function execCommand(
  bin: string,
  args: string[],
  options: ExecOptions = {}
): Promise<ExecResult> {
  try {
    const res = await execFileAsync(bin, args, {
      cwd: options.cwd,
      env: options.env ?? process.env,
      timeout: options.timeoutMs ?? 60_000,
      maxBuffer: 10 * 1024 * 1024,
      shell: false,
      windowsHide: true,
    });
    return {
      stdout: String(res.stdout ?? ''),
      stderr: String(res.stderr ?? ''),
    };
  } catch (err: any) {
    throw new CommandExecutionError(
      bin,
      args,
      err?.code ?? err?.status ?? null,
      String(err?.stdout ?? ''),
      String(err?.stderr ?? err?.message ?? ''),
      err
    );
  }
}

/**
 * Checks whether a binary is available on PATH by attempting `--version` (or custom probe args).
 */
export async function isBinaryAvailable(
  bin: string,
  probeArgs: string[] = ['--version']
): Promise<{ available: boolean; version?: string }> {
  try {
    const res = await execCommand(bin, probeArgs, { timeoutMs: 5_000 });
    const firstLine = (res.stdout || res.stderr).trim().split(/\r?\n/)[0];
    return { available: true, version: firstLine || undefined };
  } catch {
    return { available: false };
  }
}

/**
 * Runs a `git` command in `cwd` using explicit argument arrays (`shell: false`).
 */
export async function runGit(args: string[], cwd: string): Promise<ExecResult> {
  return execCommand('git', args, { cwd });
}

/**
 * Returns `-c user.name=... -c user.email=...` fallback flags only when the repository
 * or global git config lacks a commit author identity, so automated commits never fail in CI.
 */
export async function ensureGitCommitReadyArgs(cwd: string): Promise<string[]> {
  let hasName = false;
  let hasEmail = false;
  try {
    const nameRes = await runGit(['config', '--get', 'user.name'], cwd);
    hasName = nameRes.stdout.trim().length > 0;
  } catch {
    hasName = false;
  }
  try {
    const emailRes = await runGit(['config', '--get', 'user.email'], cwd);
    hasEmail = emailRes.stdout.trim().length > 0;
  } catch {
    hasEmail = false;
  }

  const extra: string[] = [];
  if (!hasName) {
    extra.push('-c', 'user.name=RepoSpec');
  }
  if (!hasEmail) {
    extra.push('-c', 'user.email=repospec@localhost');
  }
  return extra;
}

/**
 * Returns `true` when `repoUrlOrPath` represents a local filesystem path or `file://` URL
 * rather than a remote network URL (`http://`, `https://`, `ssh://`, `git://`, or SCP syntax).
 */
export function isLocalPathUrl(repoUrlOrPath: string): boolean {
  const trimmed = repoUrlOrPath.trim();
  if (!trimmed) return true;
  if (/^(https?|ssh|git):\/\//i.test(trimmed)) {
    return false;
  }
  if (/^[^/\\:@]+@[^/\\:]+:.+/.test(trimmed)) {
    return false;
  }
  return true;
}
