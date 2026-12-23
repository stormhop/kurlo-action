import { spawn, spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative, resolve } from 'node:path';
import { command, commentMarker, fromFork, output, readEvent, summary, upsertComment } from './github.mjs';
import { cliVersion, flag, input, parseVariables, splitArguments } from './inputs.mjs';
import { createMask, maskDeep, maskXml, secretForms } from './mask.mjs';
import { commentMarkdown, failed, findLine, reasons, setupMarkdown, summaryMarkdown } from './report.mjs';

const MAX_ANNOTATIONS = 10;
const env = process.env;
let mask = text => text;

function installCli(version, temp) {
  if (env.KURLO_CLI) return [env.KURLO_CLI];
  const root = join(temp, `kurlo-cli-${version}`);
  const script = join(root, 'node_modules', '@kurlo', 'cli', 'bin', 'kurlo.js');
  if (!existsSync(script)) {
    mkdirSync(root, { recursive: true });
    const install = spawnSync('npm', ['install', '--prefix', '.', '--no-audit', '--no-fund', '--ignore-scripts', `@kurlo/cli@${version}`], {
      cwd: root,
      encoding: 'utf8',
      shell: process.platform === 'win32',
    });
    if (install.error?.code === 'ENOENT') throw new Error('npm was not found on this runner. Add actions/setup-node before this step.');
    if (install.status !== 0) throw new Error(`Could not install @kurlo/cli@${version}: ${(install.stderr || install.error?.message || '').trim()}`);
  }
  return [process.execPath, script];
}

function runCli([program, ...first], args) {
  return new Promise((done, fail) => {
    const child = spawn(program, [...first, ...args], { stdio: ['ignore', 'pipe', 'pipe'] });
    const stop = randomUUID();
    let errors = '';
    process.stdout.write(`::stop-commands::${stop}\n`);
    child.stdout.on('data', chunk => process.stdout.write(chunk));
    child.stderr.on('data', chunk => {
      process.stdout.write(chunk);
      errors = (errors + chunk).slice(-4000);
    });
    const finish = () => process.stdout.write(`\n::${stop}::\n`);
    child.on('error', error => {
      finish();
      fail(error);
    });
    child.on('close', status => {
      finish();
      done({ status: status ?? 1, errors });
    });
  });
}

function annotate(results, workspace) {
  const root = env.GITHUB_WORKSPACE || process.cwd();
  const broken = results.filter(failed);
  for (const result of broken.slice(0, MAX_ANNOTATIONS)) {
    const properties = { title: `${result.method} ${result.name}` };
    if (result.file) {
      const path = join(workspace, result.file);
      const inside = relative(root, path).replaceAll('\\', '/');
      if (!inside.startsWith('..') && existsSync(path)) {
        properties.file = inside;
        properties.line = findLine(readFileSync(path, 'utf8'), result);
      }
    }
    command('error', properties, reasons(result).join('\n') || 'The request failed');
  }
  if (broken.length > MAX_ANNOTATIONS) command('notice', {}, `${broken.length - MAX_ANNOTATIONS} more failed requests are in the job summary.`);
}

async function main() {
  const temp = env.RUNNER_TEMP || tmpdir();
  const secrets = parseVariables(input(env, 'secrets'), 'secrets');
  for (const form of secretForms(Object.values(secrets))) if (!form.includes('\n')) command('add-mask', {}, form);
  mask = createMask(Object.values(secrets));

  const variables = { ...parseVariables(input(env, 'vars'), 'vars'), ...secrets };
  const event = readEvent(env);
  const empty = Object.keys(secrets).filter(key => !secrets[key]);
  if (empty.length) command('warning', {}, `No value for ${empty.join(', ')}.${fromFork(event) ? ' GitHub does not pass secrets to pull requests from forks.' : ''}`);

  const workspace = resolve(env.GITHUB_WORKSPACE || '.', input(env, 'workspace') || '.');
  const comment = flag(env, 'comment');
  const extra = splitArguments(input(env, 'args'));
  const scope = [['Workspace', 'workspace'], ['Environment', 'environment'], ['Collection', 'collection'], ['Folder', 'folder']]
    .map(([label, name]) => [label, input(env, name)])
    .filter(([, value]) => value && value !== '.');

  const reports = mkdtempSync(join(temp, 'kurlo-'));
  const jsonReport = join(reports, 'results.json');
  const junitReport = join(reports, 'junit.xml');
  const variableFile = join(reports, 'variables.json');
  const args = ['run', workspace, '--reporters', 'cli,json,junit', '--reporter-json-export', jsonReport, '--reporter-junit-export', junitReport];
  for (const [option, name] of [['--env', 'environment'], ['--collection', 'collection'], ['--folder', 'folder']]) {
    if (input(env, name)) args.push(option, input(env, name));
  }
  if (input(env, 'data')) args.push('--data', resolve(env.GITHUB_WORKSPACE || '.', input(env, 'data')));
  if (flag(env, 'fail-fast')) args.push('--fail-fast');
  args.push(...extra);

  const cli = installCli(cliVersion(input(env, 'version')), temp);
  let run;
  try {
    if (Object.keys(variables).length) {
      const values = Object.entries(variables).map(([key, value]) => ({ key, value }));
      writeFileSync(variableFile, JSON.stringify({ values }), { mode: 0o600 });
      args.push('--env-file', variableFile);
    }
    run = await runCli(cli, args);
  } finally {
    rmSync(variableFile, { force: true });
  }
  if (!existsSync(jsonReport)) throw new Error(run.errors.trim() || `kurlo run exited with code ${run.status}`);

  const report = maskDeep(JSON.parse(readFileSync(jsonReport, 'utf8')), mask);
  report.results ??= [];
  writeFileSync(jsonReport, `${JSON.stringify(report, null, 2)}\n`);
  if (existsSync(junitReport)) writeFileSync(junitReport, maskXml(readFileSync(junitReport, 'utf8'), mask));

  output(env, 'passed', report.summary.passed);
  output(env, 'failed', report.summary.failed);
  output(env, 'json-report', jsonReport);
  output(env, 'junit-report', junitReport);

  const commit = event.pull_request?.head?.sha || env.GITHUB_SHA || '';
  const repository = `${env.GITHUB_SERVER_URL}/${env.GITHUB_REPOSITORY}`;
  const fileLink = file => {
    const inside = relative(env.GITHUB_WORKSPACE || '.', join(workspace, file)).replaceAll('\\', '/');
    return commit && !inside.startsWith('..') ? `${repository}/blob/${commit}/${inside.split('/').map(encodeURIComponent).join('/').replace(/[()]/g, char => (char === '(' ? '%28' : '%29'))}` : '';
  };
  annotate(report.results, workspace);
  summary(env, summaryMarkdown(report, { scope, fileLink }));

  if (comment && event.pull_request?.number) {
    const marker = commentMarker(env, scope);
    const body = commentMarkdown(report, { scope, fileLink, marker, runUrl: `${repository}/actions/runs/${env.GITHUB_RUN_ID}`, commit });
    try {
      await upsertComment(env, input(env, 'token'), event.pull_request.number, marker, body);
    } catch (error) {
      const hint = fromFork(event) ? 'Pull requests from forks get a read-only token.' : 'The job needs the permission pull-requests: write.';
      command('warning', {}, `Could not write the pull request comment (${error.message}). ${hint}`);
    }
  }
  process.exitCode = run.status;
}

try {
  await main();
} catch (error) {
  const message = mask(error.message);
  command('error', { title: 'Kurlo' }, message);
  summary(env, setupMarkdown(message));
  process.exitCode = 1;
}
