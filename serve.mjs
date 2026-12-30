import { createServer } from 'node:http';
import { createReadStream } from 'node:fs';
import { extname } from 'node:path';

const types = { '.html':'text/html', '.css':'text/css', '.js':'text/javascript', '.wasm':'application/wasm', '.png':'image/png', '.jpg':'image/jpeg', '.ttf':'font/ttf', '.ogg':'audio/ogg', '.webmanifest':'application/manifest+json' };
const port = Number(process.env.PORT || 4173);
createServer((req,res) => {
  const path = req.url.split('?')[0];
  const asset = path === '/' ? 'index.html' : path.slice(1);
  const type = types[extname(asset)];
  if (!type || !/^[\w-]+\.\w+$/.test(asset)) return res.writeHead(404).end();
  res.setHeader('Content-Type', type);
  createReadStream(new URL(asset, import.meta.url)).on('error', () => res.writeHead(404).end()).pipe(res);
}).listen(port,'127.0.0.1', () => console.log(`Bloodrush: http://127.0.0.1:${port}/`));
