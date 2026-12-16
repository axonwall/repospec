import fs from 'node:fs';
import path from 'node:path';
import type {
  EluvixTier,
  MountStrategy,
  RepospecConfig,
  SynthesisProvider,
} from '../types.js';
import {
  generateGithubWorkflow,
  installGitHook,
  lockSpecs,
  unlockSpecs,
  verifySpecs,
} from '../guard/lock.js';
import { configureSpecKit, syncAgentGuardrails } from '../speckit/integration.js';
import {
  mountWithMeta,
  mountWithSubmodule,
  resolveWorkspacePaths,
  scaffoldSpecRepository,
  writeRepospecConfig,
} from '../topology/manager.js';
import { analyzeCodebase } from '../analyzer/codebase.js';
import { gradeSpecDocument } from '../analyzer/spec-grader.js';
import { discoverEluvixClient, formatRoutingReceiptsTable } from '../ai/eluvix.js';
import { synthesizeSpecsFromCodebase } from '../ai/synthesizer.js';
import { isBinaryAvailable } from '../utils/exec.js';
import { fileExists, isDirectory, setTreePermissions } from '../utils/fs.js';

export interface InitCommandOptions {
  strategy: MountStrategy;
  specRepo?: string;
  specPath?: string;
  codePath?: string;
  speckit: boolean;
  runSpecify?: boolean;
  agent: string;
  hooks?: boolean;
  ci?: boolean;
  claude?: boolean;
  eluvixUrl: string;
  extract?: boolean;
  provider: SynthesisProvider;
  tier: EluvixTier;
  lock: boolean;
  json?: boolean;
  cwd?: string;
}

export async function handleInitCommand(opts: InitCommandOptions): Promise<void> {
  const workspaceDir = path.resolve(opts.cwd ?? process.cwd());
  const strategy = opts.strategy;
  const projectName = path.basename(workspaceDir) || 'app';

  const defaultSpecPath = strategy === 'submodule' ? '.spec-repo' : 'spec';
  const specRelPath = opts.specPath ?? defaultSpecPath;
  const codeRelPath = opts.codePath ?? (strategy === 'submodule' ? '.' : projectName);

  const codeDir = path.resolve(workspaceDir, codeRelPath);
  const specDir = path.resolve(workspaceDir, specRelPath);

  let initialSpecMd: string | undefined;
  let initialConstitutionMd: string | undefined;
  let initialFeatureSpecMd: string | undefined;

  if (opts.extract) {
    const analysis = await analyzeCodebase(codeDir);
    const synth = await synthesizeSpecsFromCodebase(analysis, {
      provider: opts.provider,
      tier: opts.tier,
      eluvixUrl: opts.eluvixUrl,
    });
    initialSpecMd = synth.specMd;
    initialConstitutionMd = synth.constitutionMd;
    initialFeatureSpecMd = synth.featureSpecMd;
  }

  let mountedSpecDir = specDir;
  if (strategy === 'submodule') {
    const specSource = opts.specRepo
      ? opts.specRepo
      : path.resolve(workspaceDir, '..', `${projectName}-spec`);
    if (!opts.specRepo || !/^(https?|ssh|git):\/\//i.test(opts.specRepo)) {
      await scaffoldSpecRepository(specSource, {
        projectName,
        initialSpecMd,
        initialConstitutionMd,
        initialFeatureSpecMd,
      });
    }
    const mounted = await mountWithSubmodule(workspaceDir, specSource, specRelPath);
    mountedSpecDir = mounted.specDir;
    await scaffoldSpecRepository(mountedSpecDir, {
      projectName,
      initialSpecMd,
      initialConstitutionMd,
      initialFeatureSpecMd,
    });
  } else {
    fs.mkdirSync(codeDir, { recursive: true });
    await scaffoldSpecRepository(specDir, {
      projectName,
      initialSpecMd,
      initialConstitutionMd,
      initialFeatureSpecMd,
    });
    mountWithMeta(workspaceDir, {
      specRepoUrlOrPath: opts.specRepo ?? `./${specRelPath}`,
      specPath: specRelPath,
      codeRepoUrlOrPath: `./${codeRelPath}`,
      codePath: codeRelPath,
      projectName,
    });
  }

  const config: RepospecConfig = {
    version: 1,
    projectName,
    strategy,
    specRepoPath: path.relative(workspaceDir, mountedSpecDir).replace(/\\/g, '/') || specRelPath,
    specRemoteUrl: opts.specRepo,
    codeRepoPath: path.relative(workspaceDir, codeDir).replace(/\\/g, '/') || '.',
    speckit: {
      enabled: opts.speckit,
      specsLink: 'specs',
      constitutionLink: '.specify/memory/constitution.md',
      rootSpecLink: 'SPEC.md',
      agentIntegration: opts.agent,
    },
    lock: {
      readOnlyInCodeMode: true,
      manifestFile: '.repospec.lock.json',
    },
    eluvix: {
      enabled: true,
      baseUrl: opts.eluvixUrl,
      defaultTier: opts.tier,
      scrubBeforeCloud: true,
      useMemory: false,
    },
  };

  writeRepospecConfig(workspaceDir, config);
  if (codeDir !== workspaceDir) {
    writeRepospecConfig(codeDir, {
      ...config,
      specRepoPath: path.relative(codeDir, mountedSpecDir).replace(/\\/g, '/'),
      codeRepoPath: '.',
    });
  }

  if (opts.speckit) {
    await configureSpecKit(codeDir, mountedSpecDir, {
      agent: opts.agent,
      runSpecifyCli: opts.runSpecify,
    });
  }

  syncAgentGuardrails(codeDir, config, { includeClaudeMd: opts.claude });
  if (opts.hooks) {
    await installGitHook(codeDir);
  }
  if (opts.ci) {
    generateGithubWorkflow(codeDir);
  }

  const manifest = opts.lock ? await lockSpecs(workspaceDir) : null;

  if (opts.json) {
    console.log(JSON.stringify({ ok: true, config, manifest }, null, 2));
    return;
  }
  console.log(`Initialized RepoSpec (${strategy}) for "${projectName}".`);
  console.log(`  Spec repo: ${mountedSpecDir}`);
  console.log(`  Code repo: ${codeDir}`);
  console.log(`  Mode: ${manifest ? 'code (read-only locked)' : 'spec (unlocked)'}`);
}

export interface ExtractCommandOptions {
  source: string;
  out?: string;
  provider: SynthesisProvider;
  tier: EluvixTier;
  eluvixUrl?: string;
  baseUrl?: string;
  model?: string;
  apiKey?: string;
  scrub: boolean;
  memory: boolean;
  dryRun: boolean;
  lock: boolean;
  json?: boolean;
  cwd?: string;
}

export async function handleExtractCommand(opts: ExtractCommandOptions): Promise<void> {
  const workspaceDir = path.resolve(opts.cwd ?? process.cwd());
  const sourceDir = path.resolve(workspaceDir, opts.source);
  const analysis = await analyzeCodebase(sourceDir);
  const result = await synthesizeSpecsFromCodebase(analysis, {
    provider: opts.provider,
    tier: opts.tier,
    eluvixUrl: opts.eluvixUrl,
    baseUrl: opts.baseUrl,
    model: opts.model,
    apiKey: opts.apiKey,
    scrubBeforeCloud: opts.scrub,
    useMemory: opts.memory,
    dryRun: opts.dryRun,
  });

  let targetDir = opts.out ? path.resolve(workspaceDir, opts.out) : undefined;
  if (!targetDir && fileExists(path.join(workspaceDir, '.repospec.json'))) {
    targetDir = resolveWorkspacePaths(workspaceDir).specDir;
  }
  if (!targetDir) {
    targetDir = path.join(workspaceDir, '.spec-repo');
  }

  const written: string[] = [];
  if (!opts.dryRun) {
    setTreePermissions(targetDir, true);
    fs.mkdirSync(path.join(targetDir, 'specs', '001-baseline'), { recursive: true });
    const files: Array<[string, string]> = [
      ['SPEC.md', result.specMd],
      ['constitution.md', result.constitutionMd],
      [path.join('specs', '001-baseline', 'spec.md'), result.featureSpecMd],
    ];
    for (const [rel, content] of files) {
      const abs = path.join(targetDir, rel);
      fs.writeFileSync(abs, content, 'utf8');
      written.push(abs);
    }
    if (opts.lock && fileExists(path.join(workspaceDir, '.repospec.json'))) {
      await lockSpecs(workspaceDir, { commitMessage: 'spec: extract baseline from codebase' });
    }
  }

  if (opts.json) {
    console.log(
      JSON.stringify(
        {
          providerUsed: result.providerUsed,
          dryRun: opts.dryRun,
          written,
          analysis: {
            projectName: analysis.projectName,
            languages: analysis.languages,
            erosion: analysis.erosion,
          },
          receipts: result.receipts,
          grades: result.grades,
          warnings: result.warnings,
        },
        null,
        2
      )
    );
    return;
  }

  console.log(
    `Analyzed "${analysis.projectName}": ${analysis.erosion.totalFiles} files, ${analysis.erosion.totalLines} lines, erosion=${analysis.erosion.erosionScore}`
  );
  console.log(`Provider: ${result.providerUsed}${opts.dryRun ? ' (dry-run)' : ''}`);
  if (result.receipts.length > 0) {
    console.log('\nEluvix Switchyard Routing Receipts:');
    console.log(formatRoutingReceiptsTable(result.receipts));
  }
  console.log(
    `\nVigil Spec Readiness: SPEC.md=${result.grades.spec.grade} (${result.grades.spec.overallScore}/100, ready=${result.grades.spec.slopCodeReady})`
  );
  if (written.length > 0) {
    console.log(`Wrote:\n  - ${written.join('\n  - ')}`);
  }
  for (const w of result.warnings) {
    console.warn(`Warning: ${w}`);
  }
}

export async function handleModeCommand(
  mode: string,
  opts: {
    branch?: string;
    feature?: string;
    commit?: boolean;
    message?: string;
    json?: boolean;
    cwd?: string;
  }
): Promise<void> {
  const workspaceDir = path.resolve(opts.cwd ?? process.cwd());
  if (mode !== 'spec' && mode !== 'code') {
    throw new Error(`Invalid mode "${mode}". Expected "spec" or "code".`);
  }

  if (mode === 'spec') {
    const unlocked = await unlockSpecs(workspaceDir, {
      branch: opts.branch,
      featureSlug: opts.feature,
    });
    if (opts.json) {
      console.log(JSON.stringify({ ok: true, mode: 'spec', ...unlocked }, null, 2));
      return;
    }
    console.log('Unlocked Spec Mode (working tree writable).');
    if (unlocked.branch) console.log(`  Spec branch: ${unlocked.branch}`);
    if (unlocked.featureSpecPath) console.log(`  Feature spec: ${unlocked.featureSpecPath}`);
    return;
  }

  const commitMsg = opts.commit
    ? opts.message || 'spec: update specification contract'
    : opts.message;
  const manifest = await lockSpecs(workspaceDir, { commitMessage: commitMsg });
  if (opts.json) {
    console.log(JSON.stringify({ ok: true, mode: 'code', manifest }, null, 2));
    return;
  }
  console.log(`Locked Code Mode (commit=${manifest.specCommitSha ?? 'none'}, files=${Object.keys(manifest.files).length}).`);
}

export async function handleVerifyCommand(opts: {
  allowSpecMode?: boolean;
  json?: boolean;
  cwd?: string;
}): Promise<number> {
  const workspaceDir = path.resolve(opts.cwd ?? process.cwd());
  const result = await verifySpecs(workspaceDir, { allowSpecMode: opts.allowSpecMode });

  if (opts.json) {
    console.log(JSON.stringify(result, null, 2));
  } else if (result.ok) {
    console.log(
      `PASS: Specification integrity verified (${result.checkedFiles} files, ${result.checkedSymlinks} symlinks, commit=${result.specCommitSha ?? 'none'}).`
    );
  } else {
    console.error(`FAIL: Specification verification failed (${result.issues.length} issue(s)):`);
    for (const issue of result.issues) {
      console.error(`  - [${issue.kind}] ${issue.message}`);
    }
  }
  return result.ok ? 0 : 1;
}

export async function handleLintCommand(
  paths: string[],
  opts: {
    checkErosion?: string | boolean;
    maxErosion: number;
    strict?: boolean;
    json?: boolean;
    cwd?: string;
  }
): Promise<number> {
  const workspaceDir = path.resolve(opts.cwd ?? process.cwd());
  const candidates = paths.length > 0 ? paths : ['SPEC.md'];
  const reports = [];

  for (const rel of candidates) {
    const abs = path.resolve(workspaceDir, rel);
    if (!fileExists(abs)) {
      throw new Error(`Spec file not found: "${rel}"`);
    }
    if (isDirectory(abs)) {
      throw new Error(`Expected a Markdown file path, got directory: "${rel}"`);
    }
    const content = fs.readFileSync(abs, 'utf8');
    reports.push(gradeSpecDocument(content, rel));
  }

  let erosionReport = null;
  if (opts.checkErosion) {
    const codeTarget =
      typeof opts.checkErosion === 'string'
        ? path.resolve(workspaceDir, opts.checkErosion)
        : workspaceDir;
    const analysis = await analyzeCodebase(codeTarget);
    erosionReport = analysis.erosion;
  }

  const allReady = reports.every((r) => r.slopCodeReady);
  const erosionOk = !erosionReport || erosionReport.erosionScore <= opts.maxErosion;
  const passed = opts.strict ? allReady && erosionOk : true;

  if (opts.json) {
    console.log(JSON.stringify({ ok: passed, reports, erosion: erosionReport }, null, 2));
  } else {
    for (const r of reports) {
      console.log(
        `${r.filePath ?? 'spec'}: Grade ${r.grade} (${r.overallScore}/100) | words=${r.wordCount} | workedExamples=${r.workedExamplesCount} | ambiguities=${r.ambiguityMarkers.length} | slopCodeReady=${r.slopCodeReady}`
      );
      for (const rec of r.recommendations) {
        console.log(`  * ${rec}`);
      }
    }
    if (erosionReport) {
      console.log(
        `Codebase erosion: score=${erosionReport.erosionScore} (max=${opts.maxErosion}), maxFnLines=${erosionReport.maxFunctionLines}, p95FnLines=${erosionReport.p95FunctionLines}, ok=${erosionOk}`
      );
    }
  }

  return passed ? 0 : 1;
}

export async function handleDoctorCommand(opts: {
  eluvixUrl?: string;
  json?: boolean;
  cwd?: string;
}): Promise<void> {
  const workspaceDir = path.resolve(opts.cwd ?? process.cwd());
  const [gitProbe, metaProbe, specifyProbe] = await Promise.all([
    isBinaryAvailable('git', ['--version']),
    isBinaryAvailable('meta', ['--version']),
    isBinaryAvailable('specify', ['--version']),
  ]);

  const eluvixClient = await discoverEluvixClient({ preferredUrl: opts.eluvixUrl });
  let eluvixStatus: Record<string, unknown> = { reachable: false };
  if (eluvixClient) {
    try {
      const route = await eluvixClient.explainRoute('Inspect repository architecture', 'auto');
      eluvixStatus = {
        reachable: true,
        baseUrl: eluvixClient.baseUrl,
        dryRunRoute: route,
      };
    } catch {
      eluvixStatus = { reachable: true, baseUrl: eluvixClient.baseUrl };
    }
  }

  let workspaceStatus: Record<string, unknown> = { initialized: false };
  if (fileExists(path.join(workspaceDir, '.repospec.json'))) {
    const v = await verifySpecs(workspaceDir, { allowSpecMode: true });
    workspaceStatus = { initialized: true, mode: v.mode, verifyOk: v.ok, issues: v.issues };
  }

  const report = {
    binaries: { git: gitProbe, meta: metaProbe, specify: specifyProbe },
    eluvix: eluvixStatus,
    workspace: workspaceStatus,
  };

  if (opts.json) {
    console.log(JSON.stringify(report, null, 2));
    return;
  }

  console.log('RepoSpec Doctor:');
  console.log(`  git:     ${gitProbe.available ? gitProbe.version : 'missing'}`);
  console.log(`  meta:    ${metaProbe.available ? metaProbe.version : 'not installed (optional)'}`);
  console.log(`  specify: ${specifyProbe.available ? specifyProbe.version : 'not installed (optional)'}`);
  console.log(
    `  eluvix:  ${eluvixClient ? `connected (${eluvixClient.baseUrl})` : 'not running (offline static synthesis available)'}`
  );
  console.log(`  workspace: ${workspaceStatus.initialized ? `initialized (mode=${String(workspaceStatus.mode)})` : 'not initialized'}`);
}
