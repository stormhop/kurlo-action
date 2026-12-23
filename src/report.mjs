const MAX_REASON = 500;
const MAX_ROWS = 300;
const MAX_FAILURES = 50;

export function failed(result) {
  return !result.skipped && (Boolean(result.error) || result.testsPassed !== result.testsTotal);
}

export function reasons(result) {
  const tests = (result.tests ?? []).filter(test => !test.passed).map(test => (test.error ? `${test.name}: ${test.error}` : test.name));
  return [result.error, ...tests].filter(Boolean);
}

export function code(text, limit = MAX_REASON) {
  const flat = String(text ?? '').replace(/\s+/g, ' ').trim();
  const chars = [...flat];
  const short = chars.length > limit ? `${chars.slice(0, limit - 1).join('')}…` : flat;
  if (!short) return '';
  return `<code>${short.replace(/[&<>|`*_[\]()~#!\\$:@."']/g, char => `&#${char.charCodeAt(0)};`)}</code>`;
}

function plural(count, word) {
  return `${count} ${word}${count === 1 ? '' : 's'}`;
}

function duration(ms) {
  return ms < 1000 ? `${ms} ms` : `${(ms / 1000).toFixed(1)} s`;
}

function heading(report, scope) {
  const { summary } = report;
  const parts = [`${summary.passed} of ${plural(summary.requests, 'request')} passed`];
  if (summary.assertions) parts.push(`${summary.assertionsPass} of ${plural(summary.assertions, 'check')} passed`);
  parts.push(duration(summary.durationMs));
  const lines = [`### ${summary.ok ? '✅ API tests passed' : '❌ API tests failed'}`, '', parts.join(' · ')];
  if (scope.length) lines.push('', scope.map(([label, value]) => `${label} ${code(value)}`).join(' · '));
  return lines;
}

function failures(results, fileLink) {
  const broken = results.filter(failed);
  if (!broken.length) return [];
  const lines = ['', '#### Failed requests', ''];
  for (const result of broken.slice(0, MAX_FAILURES)) {
    const repeat = result.iteration > 1 ? ` · iteration ${result.iteration}` : '';
    const link = result.file ? fileLink(result.file) : '';
    lines.push(`- ${code(`${result.method} ${result.name}`)}${repeat}${link ? ` · [file](${link})` : ''}`);
    for (const reason of reasons(result).slice(0, 10)) lines.push(`  - ${code(reason)}`);
  }
  if (broken.length > MAX_FAILURES) lines.push('', `And ${broken.length - MAX_FAILURES} more. See the JSON report for all of them.`);
  return lines;
}

function table(results) {
  const lines = ['', '<details><summary>All requests</summary>', '', '| | Request | URL | Status | Time | Checks |', '|---|---|---|---|---|---|'];
  for (const result of results.slice(0, MAX_ROWS)) {
    const mark = result.skipped ? 'Skipped' : failed(result) ? '❌' : '✅';
    const checks = result.testsTotal ? `${result.testsPassed}/${result.testsTotal}` : '';
    lines.push(`| ${mark} | ${code(`${result.method} ${result.name}`, 120)} | ${code(result.url, 200)} | ${result.statusCode || ''} | ${result.skipped ? '' : duration(result.durationMs)} | ${checks} |`);
  }
  if (results.length > MAX_ROWS) lines.push('', `The first ${MAX_ROWS} of ${results.length} requests are shown.`);
  lines.push('', '</details>');
  return lines;
}

export function summaryMarkdown(report, { scope = [], fileLink = () => '' } = {}) {
  return [...heading(report, scope), ...failures(report.results ?? [], fileLink), ...table(report.results ?? []), ''].join('\n');
}

export function commentMarkdown(report, { scope = [], fileLink = () => '', marker, runUrl, commit }) {
  const lines = [marker, ...heading(report, scope), ...failures(report.results ?? [], fileLink)];
  lines.push('', `[Open the run](${runUrl})${commit ? ` · ${commit.slice(0, 7)}` : ''}`);
  let body = lines.join('\n');
  if (body.length > 60000) body = [marker, ...heading(report, scope), '', `[Open the run](${runUrl}) for the failed requests.`].join('\n');
  return body;
}

export function setupMarkdown(message) {
  return ['### ❌ API tests did not run', '', code(message, 2000), ''].join('\n');
}

export function findLine(content, result) {
  const lines = content.split(/\r?\n/);
  const names = (result.tests ?? []).filter(test => !test.passed).map(test => test.name);
  for (const name of names) {
    const index = lines.findIndex(line => name.length > 2 && line.includes(name));
    if (index >= 0) return index + 1;
  }
  const url = lines.findIndex(line => /^\s*url:/.test(line));
  return url >= 0 ? url + 1 : 1;
}
