import fs from 'node:fs';
import path from 'node:path';
import type {
  CodebaseAnalysis,
  ErosionMetrics,
  FunctionMetric,
  MinedTestExample,
  ModuleSlice,
} from '../types.js';
import { fileExists, isDirectory } from '../utils/fs.js';

const ALWAYS_SKIP_DIRS = new Set([
  '.git',
  'node_modules',
  'dist',
  'build',
  'target',
  '.venv',
  'venv',
  '__pycache__',
  'vendor',
  'coverage',
  '.next',
  '.spec-repo',
  '.specify',
]);

const EXT_TO_LANGUAGE: Record<string, string> = {
  '.ts': 'TypeScript',
  '.tsx': 'TypeScript',
  '.mts': 'TypeScript',
  '.cts': 'TypeScript',
  '.js': 'JavaScript',
  '.jsx': 'JavaScript',
  '.mjs': 'JavaScript',
  '.cjs': 'JavaScript',
  '.py': 'Python',
  '.rs': 'Rust',
  '.go': 'Go',
  '.java': 'Java',
  '.rb': 'Ruby',
  '.sh': 'Shell',
};

const MANIFEST_NAMES = new Set([
  'package.json',
  'Cargo.toml',
  'pyproject.toml',
  'go.mod',
  'requirements.txt',
]);

function loadGitignoreNames(rootDir: string): Set<string> {
  const ignored = new Set<string>();
  const giPath = path.join(rootDir, '.gitignore');
  if (!fileExists(giPath)) return ignored;
  try {
    const lines = fs.readFileSync(giPath, 'utf8').split(/\r?\n/);
    for (const raw of lines) {
      const line = raw.trim();
      if (!line || line.startsWith('#') || line.startsWith('!')) continue;
      const cleaned = line.replace(/^\/+/, '').replace(/\/+$/, '');
      if (cleaned && !cleaned.includes('*') && !cleaned.includes('/')) {
        ignored.add(cleaned);
      }
    }
  } catch {
    // Ignore unreadable .gitignore
  }
  return ignored;
}

function isTestFile(relPath: string): boolean {
  const base = path.basename(relPath);
  return (
    /\.(test|spec)\.[^.]+$/i.test(base) ||
    /_test\.[^.]+$/i.test(base) ||
    /^test_.+\.py$/i.test(base) ||
    relPath.includes('__tests__/')
  );
}

function walkSourceFiles(rootDir: string): string[] {
  const gitignoreNames = loadGitignoreNames(rootDir);
  const files: string[] = [];

  function visit(dir: string, prefix: string): void {
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    entries.sort((a, b) => a.name.localeCompare(b.name));

    for (const entry of entries) {
      if (ALWAYS_SKIP_DIRS.has(entry.name) || gitignoreNames.has(entry.name)) {
        continue;
      }
      if (entry.isSymbolicLink()) continue;
      const absPath = path.join(dir, entry.name);
      const relPath = prefix ? `${prefix}/${entry.name}` : entry.name;
      if (entry.isDirectory()) {
        visit(absPath, relPath);
      } else if (entry.isFile()) {
        files.push(relPath);
      }
    }
  }

  if (isDirectory(rootDir)) {
    visit(rootDir, '');
  }
  return files;
}

function countNetCodeBraces(line: string): { opens: number; closes: number } {
  // Strip single-line comments, quoted strings, backtick spans, and regex literals
  // before counting structural `{` and `}` braces.
  const sanitized = line
    .replace(/\/\/.*$/, '')
    .replace(/\/\*.*?\*\//g, '')
    .replace(/(["'`])(?:\\.|(?!\1).)*\1/g, '""')
    .replace(/\/(?:\\.|[^/\\\n])+\/[gimsuy]*/g, '//');

  let opens = 0;
  let closes = 0;
  for (let k = 0; k < sanitized.length; k++) {
    if (sanitized[k] === '{') opens++;
    else if (sanitized[k] === '}') closes++;
  }
  return { opens, closes };
}

function measureBraceFunctions(relPath: string, lines: string[]): FunctionMetric[] {
  const metrics: FunctionMetric[] = [];
  const fnPattern =
    /^\s*(?:export\s+(?:default\s+)?)?(?:async\s+)?function\s+([A-Za-z0-9_$]+)|^\s*(?:pub\s+(?:async\s+)?)?fn\s+([A-Za-z0-9_]+)|^\s*func\s+(?:\([^)]+\)\s*)?([A-Za-z0-9_]+)|^\s*(?:export\s+)?(?:const|let)\s+([A-Za-z0-9_$]+)\s*=\s*(?:async\s*)?\([^)]*\)\s*(?::[^=]+)?=>\s*\{/;

  for (let i = 0; i < lines.length; i++) {
    const match = lines[i].match(fnPattern);
    if (!match) continue;
    const name = match[1] || match[2] || match[3] || match[4] || 'anonymous';

    let depth = 0;
    let sawOpen = false;
    let endLine = i;

    for (let j = i; j < lines.length; j++) {
      const { opens, closes } = countNetCodeBraces(lines[j]);
      if (opens > 0) sawOpen = true;
      depth += opens - closes;
      endLine = j;
      if (sawOpen && depth <= 0) {
        break;
      }
    }

    metrics.push({
      file: relPath,
      name,
      lines: Math.max(1, endLine - i + 1),
      startLine: i + 1,
    });
  }

  return metrics;
}

function measurePythonFunctions(relPath: string, lines: string[]): FunctionMetric[] {
  const metrics: FunctionMetric[] = [];
  const defPattern = /^(\s*)(?:async\s+)?def\s+([A-Za-z0-9_]+)\s*\(/;

  for (let i = 0; i < lines.length; i++) {
    const match = lines[i].match(defPattern);
    if (!match) continue;
    const indent = match[1].length;
    const name = match[2];
    let endLine = i;

    for (let j = i + 1; j < lines.length; j++) {
      const line = lines[j];
      if (!line.trim() || line.trim().startsWith('#')) {
        continue;
      }
      const lineIndent = line.match(/^(\s*)/)?.[1].length ?? 0;
      if (lineIndent <= indent) {
        break;
      }
      endLine = j;
    }

    metrics.push({
      file: relPath,
      name,
      lines: Math.max(1, endLine - i + 1),
      startLine: i + 1,
    });
  }

  return metrics;
}

function extractSymbolsAndRoutes(
  relPath: string,
  content: string,
  exportsOut: Set<string>,
  commandsOut: Set<string>,
  routesOut: Set<string>
): void {
  const exportMatches = content.matchAll(
    /^\s*(?:export\s+(?:async\s+)?(?:function|class|interface|type|const)\s+([A-Za-z0-9_$]+)|pub\s+(?:async\s+)?(?:fn|struct|enum|trait)\s+([A-Za-z0-9_]+)|def\s+([A-Za-z0-9_]+))/gm
  );
  for (const m of exportMatches) {
    const sym = m[1] || m[2] || m[3];
    if (sym && !sym.startsWith('_')) {
      exportsOut.add(`${relPath}:${sym}`);
    }
  }

  const cmdMatches = content.matchAll(
    /\.command\(\s*['"`]([^'"`\s]+)|add_parser\(\s*['"`]([^'"`]+)|Command::new\(\s*"([^"]+)"/g
  );
  for (const m of cmdMatches) {
    const cmd = m[1] || m[2] || m[3];
    if (cmd) commandsOut.add(cmd);
  }

  const routeMatches = content.matchAll(
    /(?:app|router)\.(get|post|put|patch|delete)\(\s*['"`]([^'"`]+)|@(?:app|router)\.(get|post|put|patch|delete)\(\s*['"`]([^'"`]+)/gi
  );
  for (const m of routeMatches) {
    const method = (m[1] || m[3] || '').toUpperCase();
    const routePath = m[2] || m[4];
    if (method && routePath) {
      routesOut.add(`${method} ${routePath}`);
    }
  }
}

function mineTestsFromFile(relPath: string, content: string): MinedTestExample[] {
  const out: MinedTestExample[] = [];
  const lines = content.split(/\r?\n/);

  for (let i = 0; i < lines.length; i++) {
    const jsMatch = lines[i].match(/^\s*(?:it|test)\(\s*['"`]([^'"`]+)['"`]/);
    const pyMatch = lines[i].match(/^\s*(?:async\s+)?def\s+(test_[A-Za-z0-9_]+)/);
    const title = jsMatch?.[1] || pyMatch?.[1];
    if (!title) continue;

    const snippet = lines.slice(i, Math.min(lines.length, i + 8)).join('\n').trim();
    const lower = snippet.toLowerCase();
    const kind: MinedTestExample['kind'] =
      lower.includes('cli') || lower.includes('exec') || lower.includes('argv')
        ? 'cli'
        : lower.includes('fetch') || lower.includes('/api/') || lower.includes('http')
          ? 'http'
          : 'unit';

    out.push({
      testFile: relPath,
      title,
      snippet,
      kind,
    });
    if (out.length >= 6) break;
  }
  return out;
}

function computeErosionMetrics(
  totalFiles: number,
  totalLines: number,
  allFunctions: FunctionMetric[],
  fileTotals: Map<string, { maxFn: number; totalLines: number }>
): ErosionMetrics {
  const sortedDesc = [...allFunctions].sort((a, b) => b.lines - a.lines);
  const lengthsAsc = allFunctions.map((f) => f.lines).sort((a, b) => a - b);
  const maxFunctionLines = sortedDesc[0]?.lines ?? 0;
  const p95Idx =
    lengthsAsc.length === 0 ? 0 : Math.min(lengthsAsc.length - 1, Math.floor(lengthsAsc.length * 0.95));
  const p95FunctionLines = lengthsAsc[p95Idx] ?? 0;

  const totalFnLines = allFunctions.reduce((acc, fn) => acc + fn.lines, 0);
  const top10Count = Math.max(1, Math.ceil(sortedDesc.length * 0.1));
  const top10Lines = sortedDesc.slice(0, top10Count).reduce((acc, fn) => acc + fn.lines, 0);
  const rawConcentration = totalFnLines > 0 ? top10Lines / totalFnLines : 0;
  // Tiny codebases with fewer than 4 functions are not eroded unless functions exceed 80 lines.
  const concentration =
    allFunctions.length < 4
      ? rawConcentration * Math.min(1, maxFunctionLines / 80)
      : rawConcentration;
  const overThresholdPenalty = Math.min(0.45, Math.max(0, maxFunctionLines - 80) / 400);
  const erosionScore =
    allFunctions.length === 0
      ? 0
      : Number(Math.min(1, concentration * 0.65 + overThresholdPenalty).toFixed(3));

  const topHotspotFiles = Array.from(fileTotals.entries())
    .map(([file, stats]) => ({
      file,
      maxFunctionLines: stats.maxFn,
      totalLines: stats.totalLines,
    }))
    .sort((a, b) => b.maxFunctionLines - a.maxFunctionLines || b.totalLines - a.totalLines)
    .slice(0, 3);

  return {
    totalFiles,
    totalLines,
    totalFunctions: allFunctions.length,
    maxFunctionLines,
    p95FunctionLines,
    topHotspotFiles,
    largestFunctions: sortedDesc.slice(0, 5),
    erosionScore,
  };
}

function buildSharedRepoContextPrefix(analysis: Omit<CodebaseAnalysis, 'sharedRepoContextPrefix'>): string {
  const langSummary = Object.entries(analysis.languages)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([lang, count]) => `${lang}(${count})`)
    .join(', ');
  const moduleSummary = analysis.modules
    .slice(0, 12)
    .map((m) => `- ${m.directory}: ${m.files.length} files, ${m.totalLines} lines, exports=[${m.exports.slice(0, 5).join(', ')}]`)
    .join('\n');

  const prefix = [
    `[REPOSPEC_CONTEXT_HEADER v1]`,
    `Project: ${analysis.projectName}`,
    `Description: ${analysis.description || 'Software repository analyzed by RepoSpec.'}`,
    `Languages: ${langSummary || 'Unknown'}`,
    `Manifests: ${analysis.manifests.join(', ') || 'none'}`,
    `EntryPoints: ${analysis.entryPoints.join(', ') || 'none'}`,
    `CLI Binaries: ${analysis.cliBinaries.join(', ') || 'none'}`,
    `CLI Commands: ${analysis.cliCommands.join(', ') || 'none'}`,
    `HTTP Routes: ${analysis.httpRoutes.join(', ') || 'none'}`,
    `Erosion Metrics: files=${analysis.erosion.totalFiles}, lines=${analysis.erosion.totalLines}, functions=${analysis.erosion.totalFunctions}, maxFnLines=${analysis.erosion.maxFunctionLines}, p95FnLines=${analysis.erosion.p95FunctionLines}, erosionScore=${analysis.erosion.erosionScore}`,
    `Module Inventory:`,
    moduleSummary || '- (root)',
    `Spec Standard: Vigil SOC / SlopCodeBench (150-1500 words per feature spec, concrete Worked Input/Output Examples with exact commands and expected stdout/exit codes, zero TBD/TODO placeholders, anti-erosion module boundaries).`,
    `[/REPOSPEC_CONTEXT_HEADER]`,
  ].join('\n');

  return prefix;
}

/**
 * Performs a deterministic static analysis of `rootDir` to extract languages, manifests,
 * entrypoints, CLI commands, HTTP routes, exported symbols, mined test examples, module slices,
 * SlopCodeBench-inspired erosion metrics, and a KV-cache-friendly `sharedRepoContextPrefix`.
 */
export async function analyzeCodebase(rootDir: string): Promise<CodebaseAnalysis> {
  const absRoot = path.resolve(rootDir);
  const allRelFiles = walkSourceFiles(absRoot);

  let projectName = path.basename(absRoot) || 'project';
  let description = '';
  const manifests: string[] = [];
  const entryPoints = new Set<string>();
  const cliBinaries = new Set<string>();
  const cliCommands = new Set<string>();
  const httpRoutes = new Set<string>();
  const exportedSymbols = new Set<string>();
  const languages: Record<string, number> = {};
  const minedExamples: MinedTestExample[] = [];
  const allFunctions: FunctionMetric[] = [];
  const fileTotals = new Map<string, { maxFn: number; totalLines: number }>();
  const moduleMap = new Map<
    string,
    { files: string[]; totalLines: number; exports: Set<string>; cmds: Set<string>; routes: Set<string> }
  >();

  let sourceFileCount = 0;
  let totalLines = 0;

  for (const relPath of allRelFiles) {
    const base = path.basename(relPath);
    if (MANIFEST_NAMES.has(base)) {
      manifests.push(relPath);
      if (relPath === 'package.json') {
        try {
          const pkg = JSON.parse(fs.readFileSync(path.join(absRoot, relPath), 'utf8')) as {
            name?: string;
            description?: string;
            main?: string;
            bin?: string | Record<string, string>;
          };
          if (pkg.name) projectName = pkg.name;
          if (pkg.description) description = pkg.description;
          if (pkg.main) entryPoints.add(pkg.main);
          if (typeof pkg.bin === 'string') {
            cliBinaries.add(projectName);
            entryPoints.add(pkg.bin);
          } else if (pkg.bin && typeof pkg.bin === 'object') {
            for (const [binName, binTarget] of Object.entries(pkg.bin)) {
              cliBinaries.add(binName);
              entryPoints.add(binTarget);
            }
          }
        } catch {
          // Ignore malformed package.json
        }
      }
    }

    const ext = path.extname(relPath).toLowerCase();
    const lang = EXT_TO_LANGUAGE[ext];
    if (!lang) continue;

    let content: string;
    try {
      content = fs.readFileSync(path.join(absRoot, relPath), 'utf8');
    } catch {
      continue;
    }
    const lines = content.split(/\r?\n/);

    if (isTestFile(relPath)) {
      minedExamples.push(...mineTestsFromFile(relPath, content));
      continue;
    }

    sourceFileCount++;
    totalLines += lines.length;
    languages[lang] = (languages[lang] ?? 0) + 1;

    if (/^(src\/)?(index|main|app|server|cli)\.[^.]+$/i.test(relPath)) {
      entryPoints.add(relPath);
    }

    const fileExports = new Set<string>();
    const fileCmds = new Set<string>();
    const fileRoutes = new Set<string>();
    extractSymbolsAndRoutes(relPath, content, fileExports, fileCmds, fileRoutes);
    for (const s of fileExports) exportedSymbols.add(s);
    for (const c of fileCmds) cliCommands.add(c);
    for (const r of fileRoutes) httpRoutes.add(r);

    const fns =
      lang === 'Python'
        ? measurePythonFunctions(relPath, lines)
        : measureBraceFunctions(relPath, lines);
    allFunctions.push(...fns);
    const maxFn = fns.reduce((m, fn) => Math.max(m, fn.lines), 0);
    fileTotals.set(relPath, { maxFn, totalLines: lines.length });

    const dirName = path.posix.dirname(relPath);
    const bucket = dirName === '.' ? '(root)' : dirName.split('/').slice(0, 2).join('/');
    if (!moduleMap.has(bucket)) {
      moduleMap.set(bucket, {
        files: [],
        totalLines: 0,
        exports: new Set(),
        cmds: new Set(),
        routes: new Set(),
      });
    }
    const mod = moduleMap.get(bucket)!;
    mod.files.push(relPath);
    mod.totalLines += lines.length;
    for (const s of fileExports) mod.exports.add(s.split(':')[1] ?? s);
    for (const c of fileCmds) mod.cmds.add(c);
    for (const r of fileRoutes) mod.routes.add(r);
  }

  const modules: ModuleSlice[] = Array.from(moduleMap.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([dir, m]) => ({
      name: dir === '(root)' ? 'root' : dir.replace(/\//g, '-'),
      directory: dir,
      files: m.files,
      totalLines: m.totalLines,
      exports: Array.from(m.exports).sort(),
      cliCommands: Array.from(m.cmds).sort(),
      httpRoutes: Array.from(m.routes).sort(),
    }));

  const erosion = computeErosionMetrics(sourceFileCount, totalLines, allFunctions, fileTotals);

  const partial = {
    rootDir: absRoot,
    projectName,
    description,
    languages,
    manifests: manifests.sort(),
    entryPoints: Array.from(entryPoints).sort(),
    cliBinaries: Array.from(cliBinaries).sort(),
    cliCommands: Array.from(cliCommands).sort(),
    httpRoutes: Array.from(httpRoutes).sort(),
    exportedSymbols: Array.from(exportedSymbols).sort(),
    modules,
    minedExamples: minedExamples.slice(0, 12),
    erosion,
  };

  return {
    ...partial,
    sharedRepoContextPrefix: buildSharedRepoContextPrefix(partial),
  };
}
