export function secretForms(secrets) {
  const values = new Set();
  for (const secret of secrets) {
    for (const value of [secret, ...secret.split('\n')].map(item => item.trim()).filter(Boolean)) {
      values.add(value);
      values.add(encodeURIComponent(value));
      values.add(encodeURIComponent(value).replaceAll('%20', '+'));
    }
  }
  return [...values].sort((a, b) => b.length - a.length);
}

export function createMask(secrets) {
  const ordered = secretForms(secrets);
  return text => ordered.reduce((result, value) => result.replaceAll(value, '[secret]'), text);
}

export function maskDeep(value, mask) {
  if (typeof value === 'string') return mask(value);
  if (Array.isArray(value)) return value.map(item => maskDeep(item, mask));
  if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, maskDeep(item, mask)]));
  return value;
}

export function maskXml(text, mask) {
  const decode = value => value
    .replace(/&#(x[0-9a-f]+|\d+);/gi, (_, code) => String.fromCodePoint(code[0] === 'x' || code[0] === 'X' ? parseInt(code.slice(1), 16) : Number(code)))
    .replaceAll('&lt;', '<').replaceAll('&gt;', '>').replaceAll('&quot;', '"').replaceAll('&apos;', "'").replaceAll('&amp;', '&');
  const encode = value => value.replace(/[&<>"'\n\r\t]/g, char => `&#${char.charCodeAt(0)};`);
  const clean = value => {
    const plain = decode(value);
    const masked = mask(plain);
    return masked === plain ? value : encode(masked);
  };
  return text
    .replace(/="([^"]*)"/g, (_, value) => `="${clean(value)}"`)
    .replace(/>([^<]+)</g, (_, value) => `>${clean(value)}<`);
}
