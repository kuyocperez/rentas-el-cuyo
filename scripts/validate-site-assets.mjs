import fs from 'node:fs/promises';
import path from 'node:path';

const root = process.cwd();
const rootEntries = await fs.readdir(root, { withFileTypes: true });
const htmlFiles = rootEntries
  .filter(entry => entry.isFile() && entry.name.endsWith('.html'))
  .map(entry => entry.name);

const failures = [];
let checked = 0;

async function checkLocalReference(reference, sourceFile) {
  const value = reference.trim();
  if (!value || /^(?:#|data:|blob:|https?:|\/\/|mailto:|tel:|javascript:)/i.test(value)) return;

  let url;
  try {
    url = new URL(value, `https://rentas-el-cuyo.invalid/${sourceFile}`);
  } catch {
    return;
  }
  if (url.origin !== 'https://rentas-el-cuyo.invalid') return;

  const pathname = decodeURIComponent(url.pathname).replace(/^\/+/, '');
  if (!pathname) return;
  const absolute = path.resolve(root, pathname);
  if (!absolute.startsWith(root + path.sep)) {
    failures.push(`${sourceFile}: referencia fuera del sitio: ${value}`);
    return;
  }

  checked++;
  try {
    await fs.access(absolute);
  } catch {
    failures.push(`${sourceFile}: archivo local inexistente: ${value}`);
  }
}

for (const file of htmlFiles) {
  const html = await fs.readFile(path.join(root, file), 'utf8');
  const refs = [
    ...html.matchAll(/\b(?:src|href|poster)\s*=\s*["']([^"']+)["']/gi),
    ...html.matchAll(/url\(\s*["']?(\/[^"'\s)]+)["']?\s*\)/gi)
  ];
  for (const match of refs) {
    const value = match[1];
    if (/\.(?:html|css|js|mjs|json|webp|png|jpe?g|gif|svg|ico|mp4|webm|woff2?)(?:[?#].*)?$/i.test(value)) {
      await checkLocalReference(value, file);
    }
  }
}

const mapPath = path.join(root, 'optimized-image-map.js');
try {
  const map = await fs.readFile(mapPath, 'utf8');
  for (const match of map.matchAll(/:"(\/optimized-images\/[^"]+)"/g)) {
    await checkLocalReference(match[1], 'optimized-image-map.js');
  }
} catch {
  failures.push('No se encontró optimized-image-map.js');
}

if (failures.length) {
  console.error('Falló la validación de recursos locales:');
  for (const failure of failures) console.error(' - ' + failure);
  process.exit(1);
}

console.log(`Integridad correcta: ${htmlFiles.length} páginas HTML y ${checked} referencias locales comprobadas.`);
