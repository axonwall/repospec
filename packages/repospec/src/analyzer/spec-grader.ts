import type { SpecQualityReport } from '../types.js';

const AMBIGUITY_PATTERNS: Array<{ label: string; regex: RegExp }> = [
  { label: 'TODO', regex: /\bTODO\b/gi },
  { label: 'TBD', regex: /\bTBD\b/gi },
  { label: 'FIXME', regex: /\bFIXME\b/gi },
  { label: '[NEEDS CLARIFICATION]', regex: /\[NEEDS\s+CLARIFICATION[^\]]*\]/gi },
  { label: '???', regex: /\?\?\?/g },
  { label: 'Replace placeholder', regex: /\[Replace\s+with[^\]]*\]/gi },
];

function stripCodeForAmbiguity(markdown: string): string {
  // Strip fenced blocks and inline code spans so literal token docs in backticks
  // do not trigger false-positive unresolved ambiguity markers.
  return markdown
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/`[^`\n]+`/g, ' ');
}

function countWorkedExamples(markdown: string): number {
  const exampleHeadings = markdown.match(/^#{2,4}\s+Example\s+\d+/gim)?.length ?? 0;
  if (exampleHeadings > 0) {
    return exampleHeadings;
  }

  // Fallback: count pairs of Input/Command + Expected Output blocks
  const inputMarkers =
    markdown.match(/\*\*(?:Input|Command|Input\s*\/\s*Command|Request)[^*]*\*\*/gi)?.length ?? 0;
  const outputMarkers =
    markdown.match(/\*\*(?:Expected\s+Output|Output|Expected\s+Response)[^*]*\*\*/gi)?.length ?? 0;
  if (inputMarkers > 0 && outputMarkers > 0) {
    return Math.min(inputMarkers, outputMarkers);
  }

  return 0;
}

function computeOverallScore(params: {
  wordCount: number;
  sectionCount: number;
  workedExamplesCount: number;
  hasEdgeCases: boolean;
  hasModuleBoundaries: boolean;
  ambiguityCount: number;
}): number {
  let densityScore = 0;
  const maxSweetSpot = Math.max(1500, params.sectionCount * 350);
  if (params.wordCount >= 150 && params.wordCount <= maxSweetSpot) {
    densityScore = 25;
  } else if (params.wordCount >= 80 && params.wordCount < 150) {
    densityScore = 15;
  } else if (params.wordCount > maxSweetSpot) {
    densityScore = 18;
  } else if (params.wordCount > 0) {
    densityScore = 5;
  }

  const examplesScore =
    params.workedExamplesCount >= 2 ? 35 : params.workedExamplesCount === 1 ? 20 : 0;
  const edgeScore = params.hasEdgeCases ? 15 : 0;
  const boundaryScore = params.hasModuleBoundaries ? 15 : 0;
  const clarityScore = Math.max(0, 10 - params.ambiguityCount * 5);

  return Math.min(100, densityScore + examplesScore + edgeScore + boundaryScore + clarityScore);
}

function buildRecommendations(params: {
  wordCount: number;
  workedExamplesCount: number;
  hasEdgeCases: boolean;
  hasModuleBoundaries: boolean;
  ambiguityMarkers: string[];
}): string[] {
  const recommendations: string[] = [];
  if (params.wordCount < 150) {
    recommendations.push(
      `Expand specification to at least 150 words (currently ${params.wordCount}) so agents have unambiguous behavioral context.`
    );
  }
  if (params.workedExamplesCount < 2) {
    recommendations.push(
      `Add at least 2 concrete Worked Input/Output Examples with exact commands and expected stdout/exit codes (found ${params.workedExamplesCount}).`
    );
  }
  if (!params.hasEdgeCases) {
    recommendations.push(
      'Add an "Edge & Error Cases" section documenting invalid inputs, boundary conditions, and non-zero failure behavior.'
    );
  }
  if (!params.hasModuleBoundaries) {
    recommendations.push(
      'Document "Anti-Erosion & Module Boundaries" (e.g., core vs adapter seams, max function length targets).'
    );
  }
  if (params.ambiguityMarkers.length > 0) {
    recommendations.push(
      `Resolve all ambiguity markers before locking for implementation: ${params.ambiguityMarkers.join(', ')}.`
    );
  }
  return recommendations;
}

/**
 * Grades a specification Markdown document using criteria inspired by Vigil SOC / SlopCodeBench
 * ("If you have great specs, you don't need to prompt code review"):
 * - Optimal specification density (150-1500 words per capability/feature spec)
 * - Concrete Worked Input/Output Examples with exact commands & expected outputs
 * - Edge & Error Cases coverage
 * - Anti-Erosion & Module Boundaries guidance
 * - Zero unresolved ambiguity tokens (`TODO`, `TBD`, `[NEEDS CLARIFICATION]`, `???`)
 */
export function gradeSpecDocument(markdown: string, filePath?: string): SpecQualityReport {
  const prose = stripCodeForAmbiguity(markdown);
  const words = markdown
    .trim()
    .split(/\s+/)
    .filter((w) => w.length > 0);
  const wordCount = words.length;
  const sectionCount = (markdown.match(/^#{1,3}\s+/gm) ?? []).length;
  const workedExamplesCount = countWorkedExamples(markdown);

  const hasEdgeCases =
    /(?:edge\s*(?:&|and)?\s*error\s*cases|error\s*handling|failure\s*modes|exit\s*code:\s*`?[1-9]|non-zero|invalid\s+input)/i.test(
      markdown
    );
  const hasModuleBoundaries =
    /(?:module\s*boundar|anti-erosion|architecture|separation\s+of\s+concerns|domain\s+logic|<=?\s*80\s*lines|erosion)/i.test(
      markdown
    );

  const ambiguityMarkers: string[] = [];
  for (const { label, regex } of AMBIGUITY_PATTERNS) {
    const matches = prose.match(regex);
    if (matches && matches.length > 0) {
      ambiguityMarkers.push(`${label} (x${matches.length})`);
    }
  }

  const overallScore = computeOverallScore({
    wordCount,
    sectionCount,
    workedExamplesCount,
    hasEdgeCases,
    hasModuleBoundaries,
    ambiguityCount: ambiguityMarkers.length,
  });

  const grade: SpecQualityReport['grade'] =
    overallScore >= 90
      ? 'A'
      : overallScore >= 80
        ? 'B'
        : overallScore >= 70
          ? 'C'
          : overallScore >= 60
            ? 'D'
            : 'F';

  const slopCodeReady =
    overallScore >= 85 && workedExamplesCount >= 2 && ambiguityMarkers.length === 0;

  const recommendations = buildRecommendations({
    wordCount,
    workedExamplesCount,
    hasEdgeCases,
    hasModuleBoundaries,
    ambiguityMarkers,
  });

  return {
    filePath,
    wordCount,
    sectionCount,
    workedExamplesCount,
    hasEdgeCases,
    hasModuleBoundaries,
    ambiguityMarkers,
    overallScore,
    grade,
    slopCodeReady,
    recommendations,
  };
}
