import assert from 'node:assert/strict';
import { test } from 'node:test';
import { commentMarker, fromFork } from '../src/github.mjs';
import { cliVersion, flag, parseVariables, splitArguments } from '../src/inputs.mjs';
import { createMask, maskDeep, maskXml } from '../src/mask.mjs';
import { code, commentMarkdown, findLine, summaryMarkdown } from '../src/report.mjs';

const report = (results, summary = {}) => ({ summary: { requests: results.length, passed: 0, failed: results.length, assertions: 0, assertionsPass: 0, durationMs: 1500, ok: false, ...summary }, results });
const broken = (extra = {}) => ({ name: 'Order', method: 'GET', url: 'https://api.test/1', iteration: 1, statusCode: 500, durationMs: 5, error: '500 Internal Server Error', tests: [], testsPassed: 0, testsTotal: 0, ...extra });

test('reads variables line by line and keeps the value as written', () => {
  assert.deepEqual(parseVariables('# note\n\n a = 1 \nurl=https://x.test?a=b\nquoted="yes"\nempty=\nkey<<END\none\n  two=2\nEND\r\nlast=ok', 'vars'), {
    a: '1', url: 'https://x.test?a=b', quoted: '"yes"', empty: '', key: 'one\n  two=2', last: 'ok',
  });
});

test('never repeats a wrong secrets line in the error', () => {
  assert.throws(() => parseVariables('a=1\nhunter2', 'secrets'), { message: 'secrets: line 2 is not KEY=VALUE' });
  assert.throws(() => parseVariables('a<<END\nhunter2', 'secrets'), { message: 'secrets: the value that starts on line 1 never ends' });
});

test('splits args and keeps managed flags out', () => {
  assert.deepEqual(splitArguments(`--timeout 5000 --var "name=two words" --global-var=''`), ['--timeout', '5000', '--var', 'name=two words', '--global-var=']);
  assert.throws(() => splitArguments('--env-file=x'), /sets --env-file itself/);
  assert.throws(() => splitArguments('--reporter junit'), /sets --reporter itself/);
  assert.throws(() => splitArguments('"open'), /not closed/);
});

test('checks the version and flags', () => {
  assert.equal(cliVersion('3.4.0-rc.1'), '3.4.0-rc.1');
  for (const value of ['', '3 && ls', '../x', '^3']) assert.throws(() => cliVersion(value));
  assert.equal(flag({ INPUT_COMMENT: 'TRUE' }, 'comment'), true);
  assert.throws(() => flag({ INPUT_COMMENT: 'yes' }, 'comment'));
});

test('masks a secret as written, encoded in a URL and escaped in XML', () => {
  const mask = createMask(['a&b "c"', 'a']);
  assert.equal(mask('x=a%26b%20%22c%22'), 'x=[secret]');
  assert.deepEqual(maskDeep({ url: ['a&b "c"'], count: 2, none: null }, mask), { url: ['[secret]'], count: 2, none: null });
  assert.equal(maskXml('<t name="k=a&amp;b &#34;c&#34;" time="1">x &lt; y</t>', mask), '<t name="k=[secret]" time="1">x &lt; y</t>');
});

test('shows text from an API as plain text', () => {
  const text = code('`x` | @team <img src=x> [a](http://b) #1');
  for (const char of ['`', '|', '@', '<img', '[', '](', 'http:']) assert.ok(!text.slice(6, -7).includes(char), char);
  assert.ok(!text.slice(6, -7).replace(/&#\d+;/g, '').includes('#'));
  assert.equal(code('x'.repeat(600)).length, 500 + 13);
});

test('caps long reports', () => {
  const many = report(Array.from({ length: 5000 }, () => broken({ file: 'a.yml', error: 'e'.repeat(2000) })));
  assert.ok(Buffer.byteLength(summaryMarkdown(many)) < 1024 * 1024);
  const comment = commentMarkdown(many, { marker: '<!-- m -->', runUrl: 'https://run.test', commit: 'abcdef123456' });
  assert.ok(comment.length < 65536);
  assert.ok(comment.startsWith('<!-- m -->\n'));
});

test('points at the failed test in the request file', () => {
  const file = 'request:\n  url: "x"\n  testScriptJs: |\n    pm.test("is up", () => {})\n';
  assert.equal(findLine(file, broken({ tests: [{ name: 'is up', passed: false }] })), 4);
  assert.equal(findLine(file, broken()), 2);
  assert.equal(findLine('', broken()), 1);
});

test('keeps one comment per job and scope', () => {
  const env = { GITHUB_WORKFLOW: 'CI', GITHUB_JOB: 'api' };
  assert.equal(commentMarker(env, [['Environment', 'A']]), commentMarker(env, [['Environment', 'A']]));
  assert.notEqual(commentMarker(env, [['Environment', 'A']]), commentMarker(env, [['Environment', 'B']]));
});

test('recognises a fork', () => {
  const event = (head, base) => ({ pull_request: { head: { repo: head && { full_name: head } }, base: { repo: { full_name: base } } } });
  assert.equal(fromFork(event('a/x', 'a/x')), false);
  assert.equal(fromFork(event('b/x', 'a/x')), true);
  assert.equal(fromFork(event(null, 'a/x')), true);
  assert.equal(fromFork({}), false);
});
