const { appendFileSync, readFileSync, writeFileSync } = require('node:fs');
const { isAbsolute, relative, sep } = require('node:path');

function coveredLines(reportFile) {
  const report = JSON.parse(readFileSync(reportFile, 'utf8'));
  return new Map(Object.entries(report).map(([filename, { statementMap, s }]) => {
    const lines = new Map();
    for (const [key, location] of Object.entries(statementMap)) {
      const line = location.start.line;
      lines.set(line, Boolean(lines.get(line) || s[key] > 0));
    }
    const path = (isAbsolute(filename) ? relative(process.cwd(), filename) : filename).split(sep).join('/');
    return [path, lines];
  }));
}

const unit = coveredLines('coverage/coverage-final.json');
const http = coveredLines('coverage/http/coverage-final.json');
let total = 0;
let unitCovered = 0;
let httpAdditional = 0;
let sharedFiles = 0;
for (const [file, lines] of unit) {
  const httpLines = http.get(file);
  if (httpLines) sharedFiles++;
  for (const [line, covered] of lines) {
    total++;
    if (covered) unitCovered++;
    else if (httpLines?.get(line)) httpAdditional++;
  }
}
if (!total || !sharedFiles || !httpAdditional) throw new Error('Cobertura incompleta: nenhum ganho HTTP pôde ser associado ao código fonte.');

// Keep Jest as the denominator so the addition of integration tests does not
// silently change which source lines are included in the target.
const target = 85;
const combined = 100 * (unitCovered + httpAdditional) / total;
const result = { total, unitCovered, httpAdditional, combined, target, sharedFiles };
writeFileSync('coverage/combined.json', JSON.stringify(result, null, 2) + '\n');
const summary = `Cobertura de linhas do backend: ${combined.toFixed(2)}% (${unitCovered + httpAdditional}/${total}). Meta: ${target}%.`;
console.log(summary);
if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, summary + '\n');
if (combined < target) process.exitCode = 1;
