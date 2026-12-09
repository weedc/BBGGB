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
const classic = (await transform(js, { format: 'iife', target: 'es2022', minify: true })).code.replace(/<\/script/gi, '<\\/script');
// Preview uses its own in-memory store; opening it never changes another app's data.
const memory = `const previewMemory = new Map(); Object.defineProperty(window, 'localStorage', { configurable: true, value: { getItem: k => previewMemory.get(k) ?? null, setItem: (k,v) => previewMemory.set(k,String(v)), removeItem: k => previewMemory.delete(k), clear: () => previewMemory.clear() } });`;
const output = html.replace(/<script[^>]+src="[^"]+"[^>]*><\/script>/, '')
  .replace(/<link[^>]+href="\/assets\/[^"]+\.css"[^>]*>/,() => `<style>${css}</style>`)
  .replace('<title>우리집 가계부 · 동욱과 윤정</title>', '<title>우리집 가계부 · 화면 미리보기</title>')
  .replace('<body>', '<body><div style="padding:7px 12px;text-align:center;background:#fef9c3;color:#854d0e;font:12px/1.6 system-ui">파일 미리보기 · 샘플 데이터 · 새로고침하면 초기화돼요</div>')
  .replace('</body>', () => `<script>${memory}\n${classic}</script></body>`);
const target = process.argv[2] ? path.resolve(process.argv[2]) : path.join(root, 'preview.html');
await fs.writeFile(target, output, 'utf8');
console.log(JSON.stringify({ output: target, bytes: Buffer.byteLength(output) }));
