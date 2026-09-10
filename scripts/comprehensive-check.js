const fs = require('fs');
const path = require('path');
const { URL } = require('url');

const root = path.join(__dirname, '..', 'public');
const read = p => fs.readFileSync(p, 'utf8');
const exists = p => fs.existsSync(p) && fs.statSync(p).isFile();
const htmlFiles = [];
function walk(dir) {
  for (const name of fs.readdirSync(dir)) {
    const p = path.join(dir, name);
    const st = fs.statSync(p);
    if (st.isDirectory()) walk(p);
    else if (/\.html$/i.test(name)) htmlFiles.push(p);
  }
}
walk(root);

const server = read(path.join(__dirname, '..', 'server.js'));
const pageRoutesBlock = server.match(/const pageRoutes = \{([\s\S]*?)\};/);
const pageRoutes = new Set();
if (pageRoutesBlock) {
  for (const m of pageRoutesBlock[1].matchAll(/"(\/[^"\\]+)"\s*:/g)) pageRoutes.add(m[1]);
}
pageRoutes.add('/');
for (const slug of ['find-a-reliable-plumber-lagos','hire-electrician-nigeria','hire-web-developer-nigeria','choose-photographer-nigeria','find-cleaner-nigeria','hire-service-provider-safely']) pageRoutes.add(`/guides/${slug}`);
for (const m of server.matchAll(/app\.get\(\s*"(\/[^"\\]+)"/g)) {
  if (!m[1].includes(':') && !m[1].includes('*')) pageRoutes.add(m[1]);
}

let broken = [];
for (const file of htmlFiles) {
  const rel = path.relative(root, file).replace(/\\/g, '/');
  const parts = rel.split('/');
  const urlPath = parts.length === 1 ? (parts[0] === 'index.html' ? '/' : `/${parts[0].replace(/\.html$/i,'')}`) : `/${parts.slice(0,-1).join('/')}/${parts.at(-1).replace(/\.html$/i,'')}`;
  const html = read(file);
  for (const m of html.matchAll(/\b(?:src|href)\s*=\s*["']([^"']+)["']/gi)) {
    const ref = m[1].trim();
    if (!ref || /^(?:#|https?:|mailto:|tel:|data:|javascript:)/i.test(ref)) continue;
    const resolved = new URL(ref, `http://sabilinka.local${urlPath}`).pathname;
    if (resolved.startsWith('/api/')) continue;
    if (pageRoutes.has(resolved)) continue;
    const target = path.join(root, resolved.replace(/^\//,''));
    if (!exists(target)) broken.push(`${rel} -> ${ref} -> ${resolved}`);
  }
}

const ids = [];
for (const file of htmlFiles) {
  const html = read(file);
  const seen = new Set();
  for (const m of html.matchAll(/\bid=["']([^"']+)["']/gi)) {
    if (seen.has(m[1])) ids.push(`${path.relative(root,file)} duplicate id=${m[1]}`);
    seen.add(m[1]);
  }
}

const nested = htmlFiles.filter(f => path.dirname(f) !== root);
const nestedBad = nested.filter(f => /(?:src|href)=["']\.(?:\/|\\)(?:styles\.css|sabilinka-logo\.png|menu\.js)/i.test(read(f)));

const logo = path.join(root, 'sabilinka-logo.png');
const icon192 = path.join(root, 'icons', 'icon-192.png');
const icon512 = path.join(root, 'icons', 'icon-512.png');
const css = path.join(root, 'styles.css');
const js = path.join(root, 'app.js');

if (broken.length || ids.length || nestedBad.length || !exists(logo) || !exists(icon192) || !exists(icon512) || !exists(css) || !exists(js)) {
  console.error('Comprehensive check FAILED');
  if (broken.length) console.error(`Broken HTML local references: ${broken.length}\n` + broken.slice(0,30).join('\n'));
  if (ids.length) console.error(`Duplicate IDs: ${ids.length}\n` + ids.slice(0,30).join('\n'));
  if (nestedBad.length) console.error(`Nested pages still use ./ for core root assets: ${nestedBad.length}`);
  process.exit(1);
}

console.log(`Comprehensive check passed: ${htmlFiles.length} HTML pages, ${pageRoutes.size} clean routes, 0 broken browser-resolved local references, 0 duplicate IDs, nested asset paths corrected, core logo/icons/CSS/JS present.`);
