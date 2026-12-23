import { createServer } from 'node:http';
import { pathToFileURL } from 'node:url';

export const ACCESS_KEY = 'k3y/with&odd "chars"';

export function startServer(port = 0) {
  const comments = [];
  const server = createServer((request, response) => {
    const url = new URL(request.url, 'http://127.0.0.1');
    const answer = (status, body = {}) => {
      response.writeHead(status, { 'content-type': 'application/json' });
      response.end(JSON.stringify(body));
    };
    if (url.pathname === '/health') return answer(200, { status: 'ok' });
    if (url.pathname === '/products') return answer(url.searchParams.get('key') === ACCESS_KEY ? 200 : 401);
    if (url.pathname === '/orders/1042/refund') return answer(500);
    if (url.pathname === '/orders/1042') return answer(200, { id: 1042, total: '49.90' });
    if (!url.pathname.startsWith('/repos/')) return answer(404);
    if (request.headers.authorization !== 'Bearer writer') return answer(403);
    let body = '';
    request.on('data', chunk => { body += chunk; });
    request.on('end', () => {
      if (request.method === 'GET') return answer(200, comments);
      const text = JSON.parse(body).body;
      if (request.method === 'POST') {
        comments.push({ id: comments.length + 1, user: { type: 'Bot' }, body: text });
        return answer(201, comments.at(-1));
      }
      const comment = comments.find(item => item.id === Number(url.pathname.split('/').at(-1)));
      comment.body = text;
      return answer(200, comment);
    });
  });
  return new Promise(done => server.listen(port, '127.0.0.1', () => done({ server, comments, url: `http://127.0.0.1:${server.address().port}` })));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await startServer(4010);
