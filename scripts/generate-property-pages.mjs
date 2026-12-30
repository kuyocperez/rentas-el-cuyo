import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';

const ROOT = process.cwd();
const SITE = 'https://www.rentaselcuyo.com.mx';
const TABLE = 'properties';
const MANIFEST = '.generated-property-pages.json';
const SITEMAP = 'sitemap.xml';
const SPECIAL_ID = '1';
const SELECT = [
  'id', 'title', 'description', 'location', 'property_type',
  'max_guests', 'bedrooms', 'bathrooms',
  'nightly_price', 'weekly_price', 'monthly_price',
  'photos', 'whatsapp_phone', 'created_at'
].join(',');

function escapeHtml(value) {
  return String(value == null ? '' : value).replace(/[&<>"']/g, function (c) {
    return ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]);
  });
}
function plain(value) { return String(value == null ? '' : value).replace(/\s+/g, ' ').trim(); }
function localized(value) {
  if (value && typeof value === 'object' && !Array.isArray(value)) {
    return value.es != null ? value.es : (value.en != null ? value.en : (Object.values(value)[0] || ''));
  }
  return value == null ? '' : value;
}
function safeId(value) {
  const id = String(value == null ? '' : value);
  if (!/^[A-Za-z0-9_-]{1,80}$/.test(id)) throw new Error('ID de alojamiento no válido: ' + id);
  return id;
}
function photosOf(value) {
  let photos = value;
  if (typeof photos === 'string') {
    try { photos = JSON.parse(photos); } catch (_) { photos = [photos]; }
  }
  if (!Array.isArray(photos)) return [];
  return photos.filter(function (item) {
    return typeof item === 'string' &&
      (/^https:\/\//i.test(item.trim()) || /^\/optimized-images\/[a-f0-9]{24}\.webp$/i.test(item.trim()));
  }).map(function (item) { return item.trim(); }).slice(0, 20);
}
async function optimizedPhotos(value) {
  const photos = photosOf(value);
  return Promise.all(photos.map(async function (url) {
    if (url.startsWith('/optimized-images/')) return url;
    const filename = crypto.createHash('sha256').update(url).digest('hex').slice(0, 24) + '.webp';
    try {
      await fs.access(path.join(ROOT, 'optimized-images', filename));
      return '/optimized-images/' + filename;
    } catch (_) {
      return url;
    }
  }));
}
function numberOrNull(value) {
  if (value === null || value === undefined || value === '') return null;
  const number = Number(value);
  return Number.isFinite(number) && number >= 0 ? number : null;
}
function money(value) {
  const n = numberOrNull(value);
  return n === null ? '' : new Intl.NumberFormat('es-MX', {
    style: 'currency', currency: 'MXN', maximumFractionDigits: 0
  }).format(n);
}
function phone(value) {
  let digits = String(value == null ? '' : value).replace(/\D/g, '');
  if (digits.length === 10) digits = '52' + digits;
  return digits.length >= 11 && digits.length <= 15 ? digits : '';
}
function jsonLd(value) {
  return JSON.stringify(value).replace(/</g, '\\u003c').replace(/>/g, '\\u003e').replace(/&/g, '\\u0026');
}
async function getConfig() {
  const envUrl = process.env.SUPABASE_URL;
  const envKey = process.env.SUPABASE_PUBLISHABLE_KEY;
  if (envUrl && envKey) return { url: envUrl.replace(/\/+$/, ''), key: envKey };
  const [html, app] = await Promise.all([
    fs.readFile(path.join(ROOT, 'index.html'), 'utf8'),
    fs.readFile(path.join(ROOT, 'app.js'), 'utf8').catch(function (error) {
      if (error.code === 'ENOENT') return '';
      throw error;
    })
  ]);
  const source = html + '\n' + app;
  const urlMatch = source.match(/const\s+SUPABASE_URL\s*=\s*['"]([^'"]+)['"]/);
  const keyMatch = source.match(/const\s+SUPABASE_PUBLISHABLE_KEY\s*=\s*['"]([^'"]+)['"]/);
  if (!urlMatch || !keyMatch) throw new Error('No se encontró la configuración pública de Supabase en index.html ni app.js.');
  return { url: urlMatch[1].replace(/\/+$/, ''), key: keyMatch[1] };
}
function renderPage(row) {
  const id = safeId(row.id);
  const title = plain(localized(row.title)) || 'Alojamiento en El Cuyo';
  const location = plain(localized(row.location)) || 'El Cuyo, Yucatán';
  const description = plain(localized(row.description)) ||
    'Consulta directamente con el anfitrión para conocer los detalles de este alojamiento.';
  const type = plain(localized(row.property_type)) || 'Alojamiento';
  const guests = numberOrNull(row.max_guests);
  const bedrooms = numberOrNull(row.bedrooms);
  const bathrooms = numberOrNull(row.bathrooms);
  const prices = [
    { label: 'Por noche', value: numberOrNull(row.nightly_price) },
    { label: 'Por semana', value: numberOrNull(row.weekly_price) },
    { label: 'Por mes', value: numberOrNull(row.monthly_price) }
  ].filter(function (item) { return item.value !== null; });
  const photos = photosOf(row.photos);
  const primaryPhoto = photos[0] ? (photos[0].startsWith('/') ? SITE + photos[0] : photos[0]) : '';
  const canonical = SITE + '/alojamiento-' + encodeURIComponent(id) + '.html';
  const metaDescription = (title + " en El Cuyo, Yucatán. " +
    (guests !== null ? "Capacidad para " + guests + " huéspedes. " : "") +
    "Consulta fotos, tarifas y disponibilidad.").slice(0, 160);
  const wa = phone(row.whatsapp_phone);
  const waUrl = wa ? 'https://wa.me/' + wa + '?text=' + encodeURIComponent(
    'Hola, me interesa el alojamiento ' + title + ' que vi en Rentas El Cuyo. ¿Me puedes confirmar precio y disponibilidad?'
  ) : '';
  const facts = [type, guests !== null ? guests + ' huéspedes' : '',
    bedrooms !== null ? bedrooms + ' habitaciones' : '',
    bathrooms !== null ? bathrooms + ' baños' : ''].filter(Boolean);
  const gallery = photos.length ? '<div class="gallery">' + photos.slice(0, 4).map(function (src, index) {
    return '<img src="' + escapeHtml(src) + '" alt="' + escapeHtml(title) +
      ' en El Cuyo, fotografía ' + (index + 1) + '" ' +
      (index === 0 ? 'fetchpriority="high"' : 'loading="lazy"') + ' decoding="async">';
  }).join('') + '</div>' : '';
  const pricesHtml = prices.length ? '<section><h2>Precios publicados</h2><div class="prices">' +
    prices.map(function (item) {
      return '<div class="price">' + escapeHtml(item.label) + '<strong>' +
        escapeHtml(money(item.value)) + '</strong></div>';
    }).join('') + '</div></section>' : '';
  const contactHtml = waUrl
    ? '<a class="cta" href="' + escapeHtml(waUrl) + '" target="_blank" rel="noopener noreferrer">Consultar con el anfitrión por WhatsApp</a>'
    : '<p class="muted">El anfitrión aún no ha agregado un número de WhatsApp de contacto.</p>';
  const schema = {
    '@context': 'https://schema.org',
    '@type': 'LodgingBusiness',
    name: title,
    description: description,
    url: canonical,
    address: {
      '@type': 'PostalAddress',
      addressLocality: 'El Cuyo',
      addressRegion: 'Yucatán',
      addressCountry: 'MX'
    }
  };
  if (photos.length) schema.image = photos.slice(0, 4).map(function (photo) {
    return photo.startsWith('/') ? SITE + photo : photo;
  });
  if (guests !== null) schema.maximumAttendeeCapacity = guests;
  const schemaText = jsonLd(schema);

  return '<!doctype html>\n<html lang="es-MX">\n<head>\n' +
'<script>window.dataLayer=window.dataLayer||[];function gtag(){window.dataLayer.push(arguments);}gtag("js",new Date());gtag("config","G-LB7GKM4M4E");(function(){var started=false;function loadAnalytics(){if(started)return;started=true;var script=document.createElement("script");script.async=true;script.src="https://www.googletagmanager.com/gtag/js?id=G-LB7GKM4M4E";document.head.appendChild(script);}function scheduleAnalytics(){if("requestIdleCallback" in window){window.requestIdleCallback(loadAnalytics,{timeout:1800});}else{window.setTimeout(loadAnalytics,1200);}}if(document.readyState==="complete"){scheduleAnalytics();}else{window.addEventListener("load",scheduleAnalytics,{once:true});}})();</script>\n' +
'<meta charset="utf-8">\n<meta name="viewport" content="width=device-width, initial-scale=1">\n' +
'<meta name="theme-color" content="#071522">\n<meta name="robots" content="index,follow,max-image-preview:large">\n' +
'<meta name="description" content="' + escapeHtml(metaDescription) + '">\n' +
'<title>' + escapeHtml(title) + ' en El Cuyo, Yucatán | Rentas El Cuyo</title>\n' +
'<link rel="canonical" href="' + escapeHtml(canonical) + '">\n' +
'<link rel="icon" type="image/svg+xml" href="/favicon.svg?v=4">\n' +
'<meta property="og:type" content="website">\n<meta property="og:site_name" content="Rentas El Cuyo">\n' +
'<meta property="og:title" content="' + escapeHtml(title) + ' en El Cuyo | Rentas El Cuyo">\n' +
'<meta property="og:description" content="' + escapeHtml(metaDescription) + '">\n' +
'<meta property="og:url" content="' + escapeHtml(canonical) + '">\n' +
(photos[0] ? '<meta property="og:image" content="' + escapeHtml(primaryPhoto) + '">\n' : '') +
'<meta name="twitter:card" content="' + (photos[0] ? 'summary_large_image' : 'summary') + '">\n' +
'<meta name="twitter:title" content="' + escapeHtml(title) + ' en El Cuyo | Rentas El Cuyo">\n' +
'<meta name="twitter:description" content="' + escapeHtml(metaDescription) + '">\n' +
(photos[0] ? '<meta name="twitter:image" content="' + escapeHtml(photos[0]) + '">\n' : '') +
'<script type="application/ld+json">' + schemaText + '</script>\n' +
'<style>\n:root{color-scheme:dark;--bg:#071522;--panel:#0d2638;--ink:#eaf5f7;--muted:#a7bec8;--line:#254253;--aqua:#27d9c5;--gold:#f3bd78}*{box-sizing:border-box}body{margin:0;background:radial-gradient(ellipse at 15% 0%,#14607955,transparent 38%),var(--bg);color:var(--ink);font:16px/1.65 system-ui,-apple-system,"Segoe UI",sans-serif}.wrap{width:min(920px,calc(100% - 32px));margin:auto}.top{padding:22px 0;border-bottom:1px solid var(--line)}a{color:inherit}.brand{font-weight:850;text-decoration:none;letter-spacing:-.03em}.back{display:inline-block;margin:22px 0;color:var(--aqua);text-decoration:none}.panel{background:#0d2638dd;border:1px solid var(--line);border-radius:22px;overflow:hidden;margin:0 0 48px}.gallery{display:grid;grid-template-columns:2fr 1fr 1fr;grid-auto-rows:180px;gap:6px;background:#102b3b}.gallery img{width:100%;height:100%;object-fit:cover;display:block}.gallery img:first-child{grid-row:span 2}.body{padding:clamp(20px,5vw,38px)}.eyebrow{color:var(--aqua);font-size:.78rem;font-weight:800;letter-spacing:.14em;text-transform:uppercase}h1{font-size:clamp(2rem,6vw,3.3rem);line-height:1.1;letter-spacing:-.045em;margin:10px 0}.location,.muted{color:var(--muted)}.facts,.prices{display:flex;flex-wrap:wrap;gap:9px;margin:22px 0}.chip,.price{padding:8px 12px;border:1px solid var(--line);border-radius:999px;background:#102f42}.price{border-radius:13px;color:var(--gold)}.price strong{display:block;color:var(--ink);font-size:1.12rem}.description{white-space:pre-line}.cta{display:inline-flex;margin-top:18px;padding:13px 19px;border-radius:999px;background:linear-gradient(110deg,#18b9b1,#27ddc6);color:#05232d;font-weight:850;text-decoration:none}.note{font-size:.86rem;color:var(--muted);margin-top:22px}footer{padding:0 0 35px;color:var(--muted);font-size:.85rem}@media(max-width:620px){.gallery{grid-template-columns:1fr 1fr;grid-auto-rows:130px}.gallery img:first-child{grid-column:span 2;grid-row:auto;height:210px}}\n</style>\n</head>\n<body>\n<header class="top"><div class="wrap"><a class="brand" href="/" aria-label="Rentas El Cuyo, inicio">RENTAS EL CUYO</a></div></header>\n<main class="wrap">\n<a class="back" href="/">← Volver a todos los alojamientos</a>\n<article class="panel">\n' + gallery + '\n<div class="body">\n<span class="eyebrow">Alojamiento en El Cuyo · Yucatán</span>\n<h1>' + escapeHtml(title) + '</h1>\n<p class="location">⌖ ' + escapeHtml(location) + '</p>\n<div class="facts">' + facts.map(function (item) { return '<span class="chip">' + escapeHtml(item) + '</span>'; }).join('') + '</div>\n<section><h2>Acerca del alojamiento</h2><p class="description">' + escapeHtml(description) + '</p></section>\n' + pricesHtml + '\n' + contactHtml + '\n<p class="note">La información y las tarifas son proporcionadas por el anfitrión. Confirma directamente la disponibilidad, el precio final, la dirección exacta, los servicios y las condiciones antes de reservar.</p>\n</div></article></main>\n<footer class="wrap">Rentas El Cuyo · El Cuyo, Yucatán, México. Los precios, disponibilidad y condiciones deben confirmarse directamente con el anfitrión.</footer>\n</body></html>\n';
}
async function fetchPublished() {
  const config = await getConfig();
  const endpoint = new URL('/rest/v1/' + TABLE, config.url);
  endpoint.searchParams.set('select', SELECT);
  endpoint.searchParams.set('is_published', 'eq.true');
  endpoint.searchParams.set('order', 'created_at.desc');
  const response = await fetch(endpoint, {
    method: 'GET',
    headers: { apikey: config.key, Authorization: 'Bearer ' + config.key, Accept: 'application/json' }
  });
  if (!response.ok) throw new Error('Lectura pública de alojamientos falló: HTTP ' + response.status);
  const rows = await response.json();
  if (!Array.isArray(rows)) throw new Error('La respuesta pública no tiene el formato esperado.');
  return rows;
}
async function readManifest() {
  try {
    const value = JSON.parse(await fs.readFile(path.join(ROOT, MANIFEST), 'utf8'));
    return Array.isArray(value.files) ? value.files.filter(function (name) {
      return /^alojamiento-[A-Za-z0-9_-]+\.html$/.test(name);
    }) : [];
  } catch (error) {
    if (error.code === 'ENOENT') return [];
    throw error;
  }
}
async function updateSitemap(generatedFiles, previousFiles) {
  let xml = await fs.readFile(path.join(ROOT, SITEMAP), 'utf8');
  const oldUrls = new Set(previousFiles.map(function (file) { return SITE + '/' + file; }));
  xml = xml.replace(/<url>[\s\S]*?<\/url>/g, function (block) {
    const match = block.match(/<loc>([\s\S]*?)<\/loc>/);
    const loc = match ? match[1].trim() : '';
    if (oldUrls.has(loc) || /\/alojamiento\.html\?id=/.test(loc)) return '';
    return block;
  });
  const entries = generatedFiles.map(function (file) {
    return '  <url>\n    <loc>' + SITE + '/' + file + '</loc>\n    <changefreq>weekly</changefreq>\n    <priority>0.8</priority>\n  </url>';
  }).join('\n');
  if (!xml.includes('</urlset>')) throw new Error('sitemap.xml no contiene el cierre urlset esperado.');
  xml = xml.replace('</urlset>', (entries ? entries + '\n' : '') + '</urlset>');
  // Evita que las ejecuciones programadas acumulen líneas vacías y generen despliegues innecesarios.
  xml = xml.replace(/^[ \t]*\r?\n/gm, '').trimEnd() + '\n';
  await fs.writeFile(path.join(ROOT, SITEMAP), xml);
}
async function main() {
  const previousFiles = await readManifest();
  const rows = await fetchPublished();
  if (rows.length === 0 && previousFiles.length > 0) {
    throw new Error('La consulta pública devolvió cero alojamientos; se conserva el último conjunto de páginas para evitar una desindexación accidental.');
  }
  const generatedFiles = [];
  for (const row of rows) {
    const id = safeId(row.id);
    if (id === SPECIAL_ID) continue;
    const filename = 'alojamiento-' + id + '.html';
    const pageRow = { ...row, photos: await optimizedPhotos(row.photos) };
    await fs.writeFile(path.join(ROOT, filename), renderPage(pageRow));
    generatedFiles.push(filename);
  }
  const nextSet = new Set(generatedFiles);
  for (const filename of previousFiles) {
    if (!nextSet.has(filename)) await fs.rm(path.join(ROOT, filename), { force: true });
  }
  generatedFiles.sort();
  const staticIds = generatedFiles.map(function (file) {
    return file.replace(/^alojamiento-/, '').replace(/\.html$/, '');
  });
  await fs.writeFile(path.join(ROOT, 'property-pages.js'),
    'window.RENTAS_STATIC_PROPERTY_IDS = ' + JSON.stringify(staticIds) + ';\n');
  await fs.writeFile(path.join(ROOT, MANIFEST), JSON.stringify({
    version: 1,
    files: generatedFiles
  }, null, 2) + '\n');
  await updateSitemap(generatedFiles, previousFiles);
  console.log('Páginas estáticas generadas: ' + generatedFiles.length +
    '. Alojamientos publicados leídos: ' + rows.length + '.');
  console.log('Casa Laura se conserva en su ficha estática existente; Supabase solo recibió una solicitud GET.');
}
main().catch(function (error) {
  console.error(error.message);
  process.exitCode = 1;
});