# AGENTS.md — RepoSpec Engineering Rules

This repository implements **`repospec`**, a CLI and library for tamper-proof specification repository isolation, Spec Kit integration, and Eluvix-routed brownfield spec synthesis.

## Verification Gates

Run these commands after any change and before committing:

```bash
pnpm run build
pnpm test
pnpm run docs:build
node packages/repospec/dist/cli.js lint SPEC.md --check-erosion packages/repospec/src --strict
```

## Architectural & Security Invariants

1. **No Shell Execution**: Always use `execFile` with `shell: false` (`src/utils/exec.ts`). Never pass untrusted input to `exec` or `shell: true`.
2. **Keep `.git` Writable**: `setTreePermissions` (`src/utils/fs.ts`) must never strip write permissions inside `.git/`.
3. **Eluvix URL & Loop Safety**: Always validate/normalize Eluvix URLs via `normalizeAndValidateEluvixUrl` (`localhost` → `127.0.0.1`, block metadata IPs, refuse plaintext HTTP Bearer tokens off-loopback, enforce `ELUVIX_HOPS < 2`).
4. **Anti-Erosion**: Keep functions focused (`<= 80` lines where practical) and maintain `erosionScore <= 0.55` on `src/`.
5. **Spec Discipline**: Keep `SPEC.md` at Grade `A` (`slopCodeReady: true`, `>= 2` worked I/O examples, zero unresolved ambiguity markers).
