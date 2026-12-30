// Serves a built folder, for looking at the practice version: node tools/serve.mjs dist-solo 5199
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join } from 'node:path';

const [folder = 'dist-solo', port = '5199'] = process.argv.slice(2);
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.woff2': 'font/woff2', '.webp': 'image/webp', '.mp3': 'audio/mpeg' };
createServer(async (request, response) => {
  const path = new URL(request.url, 'http://local').pathname;
  try {
    const content = await readFile(join(folder, path === '/' ? 'index.html' : path));
    response.writeHead(200, { 'Content-Type': types[extname(path)] ?? 'text/html' }).end(content);
  } catch {
    response.writeHead(404).end();
  }
}).listen(Number(port), () => console.log(`http://localhost:${port}`));
