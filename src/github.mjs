import { createHash, randomUUID } from 'node:crypto';
import { appendFileSync, readFileSync } from 'node:fs';

const data = text => String(text).replaceAll('%', '%25').replaceAll('\r', '%0D').replaceAll('\n', '%0A');
const property = text => data(text).replaceAll(':', '%3A').replaceAll(',', '%2C');

export function command(name, properties, message) {
  const list = Object.entries(properties).filter(([, value]) => value !== undefined && value !== '').map(([key, value]) => `${key}=${property(value)}`).join(',');
  process.stdout.write(`::${name}${list ? ` ${list}` : ''}::${data(message)}\n`);
}

export function output(env, name, value) {
  if (!env.GITHUB_OUTPUT) return;
  const end = `end_${randomUUID()}`;
  appendFileSync(env.GITHUB_OUTPUT, `${name}<<${end}\n${value}\n${end}\n`);
}

export function summary(env, markdown) {
  if (env.GITHUB_STEP_SUMMARY) appendFileSync(env.GITHUB_STEP_SUMMARY, `${markdown}\n`);
}

export function readEvent(env) {
  try {
    return JSON.parse(readFileSync(env.GITHUB_EVENT_PATH, 'utf8'));
  } catch {
    return {};
  }
}

export function fromFork(event) {
  const pull = event.pull_request;
  return Boolean(pull && pull.head?.repo?.full_name !== pull.base?.repo?.full_name);
}

export function commentMarker(env, scope) {
  const parts = [env.GITHUB_WORKFLOW, env.GITHUB_JOB, ...scope.map(([label, value]) => `${label}=${value}`)];
  return `<!-- kurlo-action:${createHash('sha256').update(JSON.stringify(parts)).digest('hex').slice(0, 16)} -->`;
}

export async function upsertComment(env, token, number, marker, body) {
  const base = `${env.GITHUB_API_URL}/repos/${env.GITHUB_REPOSITORY}/issues`;
  const call = async (method, url, payload) => {
    const response = await fetch(url, {
      method,
      headers: { accept: 'application/vnd.github+json', authorization: `Bearer ${token}`, 'content-type': 'application/json', 'user-agent': 'kurlo-action' },
      body: payload && JSON.stringify(payload),
      signal: AbortSignal.timeout(20000),
    });
    if (!response.ok) throw new Error(`GitHub answered ${response.status}`);
    return response.json();
  };
  for (let page = 1; ; page++) {
    const comments = await call('GET', `${base}/${number}/comments?per_page=100&page=${page}`);
    const mine = comments.find(comment => comment.user?.type === 'Bot' && comment.body?.startsWith(marker));
    if (mine) return call('PATCH', `${base}/comments/${mine.id}`, { body });
    if (comments.length < 100) return call('POST', `${base}/${number}/comments`, { body });
  }
}
