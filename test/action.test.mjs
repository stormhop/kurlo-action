import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { ACCESS_KEY, startServer } from './server.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const skip = process.env.KURLO_CLI ? false : 'set KURLO_CLI to a kurlo binary';
let api;
let temp;

before(async () => {
  api = await startServer();
  temp = mkdtempSync(join(tmpdir(), 'kurlo-action-'));
});
after(() => {
  api.server.close();
  rmSync(temp, { recursive: true, force: true });
});

function files(folder) {
  return readdirSync(folder, { recursive: true, withFileTypes: true }).filter(item => item.isFile()).map(item => join(item.parentPath, item.name));
}

async function runAction(name, inputs, { event = {}, env = {} } = {}) {
  const folder = join(temp, name);
  const runner = join(folder, 'runner');
  mkdirSync(runner, { recursive: true });
  const paths = { output: join(folder, 'output'), summary: join(folder, 'summary'), event: join(folder, 'event.json') };
  writeFileSync(paths.output, '');
  writeFileSync(paths.summary, '');
  writeFileSync(paths.event, JSON.stringify(event));
  const values = { workspace: 'test/workspace', environment: 'CI', version: '3.4.0', vars: `baseUrl=${api.url}`, secrets: `accessKey=${ACCESS_KEY}`, token: 'writer', ...inputs };
  const child = spawn(process.execPath, [join(root, 'src/main.mjs')], {
    cwd: root,
    env: {
      ...process.env,
      ...Object.fromEntries(Object.entries(values).map(([key, value]) => [`INPUT_${key.toUpperCase()}`, value])),
      GITHUB_WORKSPACE: root, GITHUB_REPOSITORY: 'shop/api', GITHUB_SERVER_URL: 'https://github.test', GITHUB_API_URL: api.url,
      GITHUB_RUN_ID: '7', GITHUB_SHA: 'a'.repeat(40), GITHUB_WORKFLOW: 'CI', GITHUB_JOB: 'api',
      GITHUB_OUTPUT: paths.output, GITHUB_STEP_SUMMARY: paths.summary, GITHUB_EVENT_PATH: paths.event, RUNNER_TEMP: runner,
      ...env,
    },
  });
  let log = '';
  child.stdout.on('data', chunk => { log += chunk; });
  child.stderr.on('data', chunk => { log += chunk; });
  const status = await new Promise(done => child.on('close', done));
  return { status, log, summary: readFileSync(paths.summary, 'utf8'), output: readFileSync(paths.output, 'utf8'), reports: files(runner) };
}

const pull = { pull_request: { number: 5, head: { sha: 'b'.repeat(40), repo: { full_name: 'shop/api' } }, base: { repo: { full_name: 'shop/api' } } } };

test('passes and writes the summary, outputs and reports', { skip }, async () => {
  const run = await runAction('healthy', { collection: 'Catalog' });
  assert.equal(run.status, 0, run.log);
  assert.match(run.summary, /API tests passed/);
  assert.match(run.summary, /2 of 2 requests passed · 2 of 2 checks passed/);
  assert.match(run.output, /passed<<(\S+)\n2\n\1/);
  assert.match(run.output, /failed<<(\S+)\n0\n\1/);
  assert.deepEqual(run.reports.map(file => file.split(/[\\/]/).at(-1)).sort(), ['junit.xml', 'results.json']);
  assert.ok(!run.log.includes('::error'));
});

test('fails on a 500 and a failed check, and points at the files', { skip }, async () => {
  const run = await runAction('broken', { collection: 'Orders' });
  const requests = 'test/workspace/workspaces/Shop/collections/Orders/requests';
  assert.equal(run.status, 1, run.log);
  assert.ok(run.log.includes(`::error title=POST Refund order,file=${requests}/POST-1-refund-order.yml,line=12::500 Internal Server Error`), run.log);
  assert.ok(run.log.includes(`file=${requests}/GET-2-get-order.yml,line=19::total is a number`), run.log);
  assert.match(run.summary, /API tests failed/);
  assert.ok(run.summary.includes(`https://github.test/shop/api/blob/${'a'.repeat(40)}/${requests}/POST-1-refund-order.yml`));
});

test('keeps secrets out of everything it writes', { skip }, async () => {
  const run = await runAction('secrets', { collection: 'Orders' });
  const written = [run.summary, run.output, ...run.reports.map(file => readFileSync(file, 'utf8'))].join('\n');
  for (const form of [ACCESS_KEY, encodeURIComponent(ACCESS_KEY), encodeURIComponent(ACCESS_KEY).replaceAll('%20', '+'), 'k3y']) assert.ok(!written.includes(form), form);
  assert.ok(written.includes('[secret]'));
  const beforeRun = run.log.slice(0, run.log.indexOf('::stop-commands::'));
  for (const form of [ACCESS_KEY, encodeURIComponent(ACCESS_KEY)]) assert.ok(beforeRun.includes(`::add-mask::${form.replaceAll('%', '%25')}\n`), form);
});

test('does not run workflow commands printed by a script', { skip }, async () => {
  const { log } = await runAction('commands', { collection: 'Orders', args: '--verbose' });
  const stop = /::stop-commands::(\S+)/.exec(log);
  const printed = log.indexOf('::warning::printed by a script');
  assert.ok(printed > stop.index && printed < log.indexOf(`::${stop[1]}::`, stop.index + stop[0].length), log);
});

test('stops at the first failure with fail-fast', { skip }, async () => {
  const run = await runAction('fast', { collection: 'Orders', 'fail-fast': 'true' });
  assert.equal(run.status, 1);
  assert.match(run.summary, /0 of 1 request passed/);
  assert.match(run.summary, /POST Refund order/);
});

test('explains a setup problem', { skip }, async () => {
  const run = await runAction('setup', { environment: 'Nope' });
  assert.notEqual(run.status, 0);
  assert.match(run.summary, /API tests did not run/);
  assert.match(run.log, /::error title=Kurlo::.*Nope/);
  assert.deepEqual(run.reports, []);
});

test('writes one pull request comment and updates it', { skip }, async () => {
  api.comments.length = 0;
  api.comments.push({ id: 1, user: { type: 'User' }, body: 'looks good' });
  await runAction('comment-1', { collection: 'Orders', comment: 'true' }, { event: pull });
  assert.equal(api.comments.length, 2);
  assert.match(api.comments[1].body, /API tests failed[\s\S]*actions\/runs\/7\) · bbbbbbb/);
  await runAction('comment-2', { collection: 'Orders', comment: 'true', 'fail-fast': 'true' }, { event: pull });
  assert.equal(api.comments.length, 2);
  assert.match(api.comments[1].body, /0 of 1 request passed/);
  assert.equal(api.comments[0].body, 'looks good');
});

test('a fork without permissions still gets the summary', { skip }, async () => {
  const fork = structuredClone(pull);
  fork.pull_request.head.repo.full_name = 'someone/api';
  const run = await runAction('fork', { collection: 'Catalog', comment: 'true', token: 'reader', secrets: 'accessKey=' }, { event: fork });
  assert.equal(run.status, 1);
  assert.match(run.log, /::warning::No value for accessKey\. GitHub does not pass secrets/);
  assert.match(run.log, /::warning::Could not write the pull request comment \(GitHub answered 403\)\. Pull requests from forks/);
  assert.match(run.summary, /1 of 2 requests passed/);
});
