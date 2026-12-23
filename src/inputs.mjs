const KEY = /^[A-Za-z_][\w.-]*$/;
const MANAGED = ['workspace', 'env', 'collection', 'folder', 'data', 'env-file', 'reporter', 'reporters', 'reporter-json-export', 'reporter-junit-export'];

export function input(env, name) {
  return (env[`INPUT_${name.toUpperCase()}`] ?? '').trim();
}

export function flag(env, name) {
  const value = input(env, name).toLowerCase();
  if (value === '' || value === 'false') return false;
  if (value === 'true') return true;
  throw new Error(`${name} must be true or false`);
}

export function parseVariables(text, name) {
  const values = {};
  const lines = text.split(/\r?\n/);
  for (let index = 0; index < lines.length; index++) {
    const line = lines[index].trimStart();
    if (line.trim() === '' || line.startsWith('#')) continue;
    const start = index + 1;
    const block = /^([^=\s]+?)<<(\S+)\s*$/.exec(line);
    if (block && KEY.test(block[1])) {
      const body = [];
      for (index++; index < lines.length && lines[index].trim() !== block[2]; index++) body.push(lines[index]);
      if (index === lines.length) throw new Error(`${name}: the value that starts on line ${start} never ends`);
      values[block[1]] = body.join('\n');
      continue;
    }
    const split = line.indexOf('=');
    const key = line.slice(0, split).trim();
    if (split < 1 || !KEY.test(key)) throw new Error(`${name}: line ${start} is not KEY=VALUE`);
    values[key] = line.slice(split + 1).trim();
  }
  return values;
}

export function splitArguments(text) {
  const words = [];
  let word = '';
  let open = '';
  let started = false;
  for (const char of text) {
    if (open) {
      if (char === open) open = '';
      else word += char;
    } else if (char === '"' || char === "'") {
      open = char;
      started = true;
    } else if (/\s/.test(char)) {
      if (started) words.push(word);
      word = '';
      started = false;
    } else {
      word += char;
      started = true;
    }
  }
  if (open) throw new Error('args: a quote is not closed');
  if (started) words.push(word);
  for (const item of words) {
    const name = /^--?([^=]+)/.exec(item)?.[1];
    if (MANAGED.includes(name)) throw new Error(`args: the action sets --${name} itself; use its inputs`);
  }
  return words;
}

export function cliVersion(value) {
  if (!/^[0-9A-Za-z][0-9A-Za-z.-]*$/.test(value)) throw new Error('version must be a version of @kurlo/cli, such as 3.4.0');
  return value;
}
