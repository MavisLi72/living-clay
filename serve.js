// Serves the studio on this computer: `npm start`, or `node serve.js 4000`.
import { readFile } from 'node:fs/promises';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const PORT = 3000;
const root = import.meta.dirname;
const types = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.wav': 'audio/wav',
  '.webp': 'image/webp',
  '.png': 'image/png',
};

// The file an address asks for, or the status that turns it away.
function locate(url) {
  let pathname;
  try {
    pathname = decodeURIComponent(url.split(/[?#]/)[0]);
  } catch {
    return { status: 400 };
  }
  const file = path.join(root, pathname.endsWith('/') ? `${pathname}index.html` : pathname);
  const inside = path.relative(root, file);
  if (inside.split(path.sep).some((part) => part.startsWith('.'))) return { status: 403 };
  return { file };
}

export function createSite() {
  return http.createServer(async (request, response) => {
    const { file, status } = locate(request.url);
    if (!file) return response.writeHead(status).end();
    try {
      const body = await readFile(file);
      const type = types[path.extname(file)] || 'application/octet-stream';
      response.writeHead(200, { 'content-type': type, 'cache-control': 'no-cache' }).end(body);
    } catch (error) {
      const missing = ['ENOENT', 'EISDIR', 'ENOTDIR'].includes(error.code);
      if (!missing) console.error(`Could not read ${file}.`, error);
      response.writeHead(missing ? 404 : 500).end();
    }
  });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const port = Number(process.argv[2] || PORT);
  createSite()
    .on('error', (error) => {
      console.error(error.code === 'EADDRINUSE' ? `Port ${port} is already in use. Try: node serve.js ${port + 1}` : error);
      process.exitCode = 1;
    })
    .listen(port, '127.0.0.1', () => console.info(`Living Clay is at http://localhost:${port}`));
}
