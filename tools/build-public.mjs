// Public site for GitHub Pages and Cloudflare Pages.
// Leaves out the internal debug hook, recorded solutions, and solver tools.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const dist = path.join(root, 'dist');
const skipNames = new Set([
  'solutions.js', 'solutions2.js', 'solutions3.js', 'internal.js',
  'owner-page.js', 'owner-report.js',
  'dev.html', 'dist', 'node_modules', '.git', 'tools', 'functions', 'server', 'worker',
]);

function copy(src, dest) {
  const st = fs.statSync(src);
  if (st.isDirectory()) {
    fs.mkdirSync(dest, { recursive: true });
    for (const name of fs.readdirSync(src)) {
      if (skipNames.has(name)) continue;
      copy(path.join(src, name), path.join(dest, name));
    }
    return;
  }
  fs.copyFileSync(src, dest);
}

fs.rmSync(dist, { recursive: true, force: true });
fs.mkdirSync(dist, { recursive: true });
for (const name of ['index.html', '.nojekyll', 'assets', 'vendor', 'src']) {
  const src = path.join(root, name);
  if (fs.existsSync(src)) copy(src, path.join(dist, name));
}

const leaked = [];
function walk(dir) {
  for (const name of fs.readdirSync(dir)) {
    const p = path.join(dir, name);
    if (fs.statSync(p).isDirectory()) walk(p);
    else if (/solutions|internal\.js|dev\.html|owner-page|owner-report/.test(name)) leaked.push(p);
    else if (p.includes(`${path.sep}worker${path.sep}`) || p.includes(`${path.sep}functions${path.sep}`) || p.includes(`${path.sep}tools${path.sep}`)) leaked.push(p);
  }
}
walk(dist);
if (leaked.length) {
  console.error('public build still contains', leaked);
  process.exit(1);
}
console.log('public build', dist);
