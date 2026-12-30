import assert from 'node:assert/strict';
import { chromium } from 'playwright';

const siteUrl = (process.env.SITE_URL || 'https://www.rentaselcuyo.com.mx').replace(/\/$/, '');
const browser = await chromium.launch({ headless: true });
const pageErrors = [];

try {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  page.on('pageerror', error => pageErrors.push(error.message));

  const response = await page.goto(siteUrl + '/', { waitUntil: 'domcontentloaded', timeout: 60000 });
  assert.equal(response?.status(), 200, 'La página principal no respondió HTTP 200.');
  const homeHeading = await page.locator('h1').first().innerText();
  assert.match(homeHeading, /Casas en renta y hospedaje en El Cuyo/i, 'El H1 principal no refleja la búsqueda prioritaria.');

  await page.waitForFunction(
    () => document.querySelectorAll('#catalog .property-card').length > 0,
    null,
    { timeout: 60000 }
  );

  const cardCount = await page.locator('#catalog .property-card').count();
  assert.equal(cardCount, 2, `El catálogo esperaba exactamente los dos alojamientos publicados; encontró ${cardCount}.`);
  const catalogText = await page.locator('#catalog').innerText();
  assert.match(catalogText, /Casa Junab/i, 'No aparece Casa Junab en el catálogo.');
  assert.match(catalogText, /Penthouse Casa Laura/i, 'No aparece Penthouse Casa Laura en el catálogo.');

  const firstCardLink = await page.locator('#catalog .property-card a').first().getAttribute('href');
  assert.equal(firstCardLink, 'alojamiento-3.html', 'El catálogo no enlaza Casa Junab con su ficha estática indexable.');

  const [appResponse, imageMapResponse, propertyMapResponse, propertyPageResponse, lauraPageResponse, ownerPageResponse] = await Promise.all([
    page.request.get(siteUrl + '/app.js'),
    page.request.get(siteUrl + '/optimized-image-map.js'),
    page.request.get(siteUrl + '/property-pages.js'),
    page.request.get(siteUrl + '/alojamiento-3.html'),
    page.request.get(siteUrl + '/penthouse-casa-laura.html'),
    page.request.get(siteUrl + '/publicar-alojamiento-el-cuyo.html')
  ]);
  assert.equal(appResponse.status(), 200, 'app.js no se pudo descargar.');
  assert.equal(imageMapResponse.status(), 200, 'optimized-image-map.js no se pudo descargar.');
  assert.equal(propertyMapResponse.status(), 200, 'property-pages.js no se pudo descargar.');
  assert.equal(propertyPageResponse.status(), 200, 'La ficha estática de Casa Junab no responde HTTP 200.');
  assert.equal(lauraPageResponse.status(), 200, 'La ficha estática de Penthouse Casa Laura no responde HTTP 200.');
  const lauraHtml = await lauraPageResponse.text();
  assert.ok(lauraHtml.includes('Penthouse Casa Laura') && lauraHtml.includes('/optimized-images/'), 'La ficha de Casa Laura no contiene el título y su galería optimizada.');
  assert.equal(ownerPageResponse.status(), 200, 'La página para propietarios no responde HTTP 200.');
  const ownerHtml = await ownerPageResponse.text();
  assert.ok(ownerHtml.includes('Publica tu alojamiento en El Cuyo gratis'), 'La página para propietarios no contiene el título SEO esperado.');
  assert.ok(ownerHtml.includes('/alojamiento-3.html') && ownerHtml.includes('/penthouse-casa-laura.html'), 'La página para propietarios no enlaza los ejemplos publicados.');
  const appSource = await appResponse.text();
  for (const requiredAdminText of ['admin-photo-grid', 'Fotografías propuestas', 'Nombre del alojamiento']) {
    assert.ok(appSource.includes(requiredAdminText), `No se encontró la corrección del panel: ${requiredAdminText}.`);
  }
  for (const eventName of ['generate_lead', 'sign_up', 'login', 'contact']) {
    assert.ok(appSource.includes(eventName), `No se encontró el evento de analítica ${eventName} en app.js.`);
  }

  await page.locator('#catalog .property-card img').first().scrollIntoViewIfNeeded();
  await page.waitForFunction(() => {
    const image = document.querySelector('#catalog .property-card img');
    return Boolean(image && image.complete && image.naturalWidth > 0);
  }, null, { timeout: 30000 });

  const detailImageCounts = {};
  for (const [name, path] of [['Casa Junab', '/alojamiento-3.html'], ['Penthouse Casa Laura', '/penthouse-casa-laura.html']]) {
    await page.goto(siteUrl + path, { waitUntil: 'domcontentloaded', timeout: 30000 });
    await page.waitForFunction(() => document.querySelectorAll('.gallery img').length >= 4, null, { timeout: 15000 });
    await page.locator('.gallery img').evaluateAll(images => images.forEach(image => { image.loading = 'eager'; }));
    await page.waitForFunction(() => {
      const images = [...document.querySelectorAll('.gallery img')];
      return images.length >= 4 && images.every(image => image.complete && image.naturalWidth > 0);
    }, null, { timeout: 30000 });
    detailImageCounts[name] = await page.locator('.gallery img').count();
  }
  await page.goto(siteUrl + '/', { waitUntil: 'domcontentloaded', timeout: 30000 });
  await page.waitForFunction(() => document.querySelectorAll('#catalog .property-card').length === 2, null, { timeout: 30000 });
  await page.locator('#searchText').fill('Junab');
  await page.waitForFunction(
    () => document.querySelectorAll('#catalog .property-card').length === 1,
    null,
    { timeout: 10000 }
  );
  await page.locator('#searchText').fill('');
  await page.waitForFunction(
    () => document.querySelectorAll('#catalog .property-card').length >= 2,
    null,
    { timeout: 10000 }
  );

  await page.locator('#loginButton').click();
  await page.locator('#authModal').waitFor({ state: 'visible', timeout: 10000 });
  await page.locator('#closeAuthButton').click();

  await page.locator('#hostPublishButton').click();
  await page.locator('#authModal').waitFor({ state: 'visible', timeout: 10000 });
  const ownerSignupTitle = await page.locator('#authTitle').innerText();
  assert.equal(ownerSignupTitle, 'Crear cuenta', 'El botón para propietarios no inicia el registro.');
  await page.locator('#closeAuthButton').click();

  await page.locator('#menuToggle').click();
  const mobileMenuOpen = await page.locator('#mainNav').evaluate(element => element.classList.contains('open'));
  assert.ok(mobileMenuOpen, 'El menú móvil no se abrió.');
  const mobileDiagnostics = await page.evaluate(() => ({
    overflow: document.documentElement.scrollWidth - window.innerWidth,
    elements: [...document.querySelectorAll('body *')].map(element => {
      const rect = element.getBoundingClientRect();
      return {
        tag: element.tagName.toLowerCase(),
        id: element.id || '',
        className: typeof element.className === 'string' ? element.className.slice(0, 100) : '',
        text: (element.textContent || '').trim().replace(/\\s+/g, ' ').slice(0, 100),
        left: Math.round(rect.left),
        right: Math.round(rect.right),
        width: Math.round(rect.width),
        scrollWidth: element.scrollWidth,
        clientWidth: element.clientWidth
      };
    }).filter(item => item.right > window.innerWidth + 2 || item.left < -2)
      .sort((a, b) => b.right - a.right)
      .slice(0, 12)
  }));
  const mobileOverflow = mobileDiagnostics.overflow;
  assert.ok(mobileOverflow <= 2, `Desbordamiento horizontal en móvil: ${mobileOverflow}px. Elementos: ${JSON.stringify(mobileDiagnostics.elements)}`);

  const legacyResponse = await page.goto(siteUrl + '/rentas-el-cuyo', { waitUntil: 'domcontentloaded', timeout: 30000 });
  assert.ok(legacyResponse && legacyResponse.status() < 400, 'La ruta antigua /rentas-el-cuyo no se pudo abrir.');
  await page.waitForURL(url => url.origin === new URL(siteUrl).origin && url.pathname === '/', { timeout: 15000 });
  assert.equal(page.url(), siteUrl + '/', 'La ruta antigua no redirigió a la página principal.');
  await page.locator('#contactWhatsAppButton').evaluate(element => {
    element.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
  });
  const contactTracked = await page.evaluate(() =>
    Array.isArray(window.dataLayer) && window.dataLayer.some(item => item[0] === 'event' && item[1] === 'contact')
  );
  assert.ok(contactTracked, 'El clic de contacto por WhatsApp no se registró en Analytics.');

  await page.setViewportSize({ width: 1365, height: 900 });
  const desktopOverflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  assert.ok(desktopOverflow <= 2, `La página tiene desbordamiento horizontal en escritorio: ${desktopOverflow}px.`);

  assert.deepEqual(pageErrors, [], 'El navegador registró errores JavaScript no controlados.');
  console.log(JSON.stringify({
    status: 'success',
    homeHttp: response.status(),
    publishedCards: cardCount,
    firstListingLink: firstCardLink,
    homeHeading,
    ownerSignup: 'success',
    mobileHorizontalOverflowPx: mobileOverflow,
    staticListingHttp: propertyPageResponse.status(),
    casaLauraListingHttp: lauraPageResponse.status(),
    detailImageCounts,
    ownerLandingHttp: ownerPageResponse.status(),
    localScriptsHttp: [appResponse.status(), imageMapResponse.status(), propertyMapResponse.status()],
    firstListingImageLoaded: true,
    searchFilter: 'success',
    loginModal: 'success',
    mobileMenu: 'success',
    legacyRouteRedirect: 'success',
    whatsappAnalytics: 'success',
    ownerLandingContent: 'success',
    desktopHorizontalOverflowPx: desktopOverflow,
    uncaughtJavaScriptErrors: pageErrors.length
  }, null, 2));
} finally {
  await browser.close();
}
