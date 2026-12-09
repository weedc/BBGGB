// Apps Script용 한 파일 앱(index.html) 만들기: JS·CSS를 넣고, 실제 localStorage를 그대로 쓴다.
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { transform } from 'esbuild';
const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const html = await fs.readFile(path.join(root, 'dist/index.html'), 'utf8');
const jsPath = html.match(/<script[^>]+src="([^"]+)"[^>]*><\/script>/)?.[1];
const cssPath = html.match(/<link[^>]+href="(\/assets\/[^"]+\.css)"[^>]*>/)?.[1];
if (!jsPath || !cssPath) throw Error('npm run build를 먼저 실행하세요.');
const js = await fs.readFile(path.join(root, 'dist', jsPath.replace(/^\//, '')), 'utf8');
const css = await fs.readFile(path.join(root, 'dist', cssPath.replace(/^\//, '')), 'utf8');
const classic = (await transform(js, { format: 'iife', target: 'es2022', minify: true })).code.replace(/<\/script/gi, '<\/script');
const out = html.replace(/<script[^>]+src="[^"]+"[^>]*><\/script>/, '')
  .replace(/<link[^>]+href="\/assets\/[^"]+\.css"[^>]*>/, () => `<style>${css}</style>`)
  .replace('</body>', () => `<script>${classic}</script></body>`);
const target = process.argv[2] ? path.resolve(process.argv[2]) : path.join(root, 'apps-script/index.html');
await fs.writeFile(target, out, 'utf8');
console.log(JSON.stringify({ output: target, bytes: Buffer.byteLength(out) }));
