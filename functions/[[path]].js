/**
 * Cloudflare Pages Function (Catch-all edge redirector)
 * Mengarahkan /<slug> atau /<slug>.mp4 secara real-time berdasarkan data Firestore,
 * dan mengarahkan slug acak/tidak dikenal ke DirectLink Adsterra.
 */

const FIREBASE_PROJECT_ID = 'smooth-dreamer-kdrm3';
const FIRESTORE_DATABASE_ID = 'ai-studio-716a0fa4-fc06-4482-af0e-86baffcb849e';
const ADSTERRA_FALLBACK_URL = 'https://asiafilm.org/4/06d4cd2cd1497f0432d380c572afbc69';
const STATIC_ASSET_REGEX = /\.(js|mjs|css|map|png|jpe?g|gif|svg|ico|webp|woff2?|ttf|eot|json|xml|txt|html|pdf|webmanifest)$/i;

function readStringField(fields, key) {
  return fields && fields[key] && typeof fields[key].stringValue === 'string'
    ? fields[key].stringValue
    : '';
}

function readIntField(fields, key, fallback) {
  if (fields && fields[key] && fields[key].integerValue !== undefined) {
    const parsed = Number(fields[key].integerValue);
    if (!Number.isNaN(parsed)) return parsed;
  }
  return fallback;
}

function buildTargetUrl(fields) {
  const raw = readStringField(fields, 'destinationUrl');
  if (!raw || !/^https?:\/\//i.test(raw)) return null;
  try {
    const url = new URL(raw);
    const utmSource = readStringField(fields, 'utmSource');
    const utmMedium = readStringField(fields, 'utmMedium');
    const utmCampaign = readStringField(fields, 'utmCampaign');
    const utmContent = readStringField(fields, 'utmContent');
    if (utmSource && !url.searchParams.has('utm_source')) url.searchParams.set('utm_source', utmSource);
    if (utmMedium && !url.searchParams.has('utm_medium')) url.searchParams.set('utm_medium', utmMedium);
    if (utmCampaign && !url.searchParams.has('utm_campaign')) url.searchParams.set('utm_campaign', utmCampaign);
    if (utmContent && !url.searchParams.has('utm_content')) url.searchParams.set('utm_content', utmContent);
    return url.toString();
  } catch {
    return null;
  }
}

function redirectNoCache(targetUrl, statusCode = 302) {
  return new Response(null, {
    status: statusCode,
    headers: {
      Location: targetUrl,
      'Cache-Control': 'no-store, no-cache, must-revalidate, max-age=0',
      Pragma: 'no-cache',
      Expires: '0',
    },
  });
}

const EDGE_CACHE_TTL_SECONDS = 60;

async function fetchPublicRedirectDoc(firestoreUrl, context) {
  const cache = typeof caches !== 'undefined' && caches.default ? caches.default : null;
  const cacheKey = new Request(firestoreUrl, { method: 'GET' });

  if (cache) {
    try {
      const cached = await cache.match(cacheKey);
      if (cached) {
        return cached;
      }
    } catch {
      // Abaikan error cache dan lanjut fetch langsung
    }
  }

  const fsRes = await fetch(firestoreUrl, {
    headers: { Accept: 'application/json' },
    cf: {
      cacheTtlByStatus: {
        '200-299': EDGE_CACHE_TTL_SECONDS,
        '404': EDGE_CACHE_TTL_SECONDS,
        '429-599': 0,
      },
    },
  });

  if (cache && (fsRes.status === 200 || fsRes.status === 404)) {
    try {
      const bodyText = await fsRes.clone().text();
      const cacheableRes = new Response(bodyText, {
        status: fsRes.status,
        headers: {
          'Content-Type': 'application/json',
          'Cache-Control': `public, max-age=${EDGE_CACHE_TTL_SECONDS}`,
        },
      });
      context.waitUntil(cache.put(cacheKey, cacheableRes).catch(() => {}));
    } catch {
      // Abaikan jika penyimpanan cache gagal
    }
  }

  return fsRes;
}

export async function onRequestGet(context) {
  const { request, env } = context;
  const url = new URL(request.url);
  const pathname = url.pathname.replace(/\/+$/, '');

  // Lewati halaman utama dashboard, aset statis web, dan endpoint API (kecuali .mp4)
  if (
    !pathname ||
    pathname === '/' ||
    pathname.startsWith('/assets/') ||
    pathname.startsWith('/src/') ||
    pathname.startsWith('/api/') ||
    pathname.startsWith('/__') ||
    pathname.startsWith('/@') ||
    STATIC_ASSET_REGEX.test(pathname)
  ) {
    return context.next();
  }

  const segments = pathname.split('/').filter(Boolean);
  if (segments.length === 0 || segments.length > 2) {
    return redirectNoCache(ADSTERRA_FALLBACK_URL, 302);
  }

  const candidateSlug = segments[segments.length - 1].toLowerCase();
  if (candidateSlug.length > 80 || !/^[a-zA-Z0-9_-]+(\.mp4)?$/.test(candidateSlug)) {
    return redirectNoCache(ADSTERRA_FALLBACK_URL, 302);
  }

  const firestoreUrl = `https://firestore.googleapis.com/v1/projects/${FIREBASE_PROJECT_ID}/databases/${FIRESTORE_DATABASE_ID}/documents/publicRedirects/${encodeURIComponent(candidateSlug)}`;

  try {
    const fsRes = await fetchPublicRedirectDoc(firestoreUrl, context);
    if (fsRes.status === 404) {
      return redirectNoCache(ADSTERRA_FALLBACK_URL, 302);
    }
    if (!fsRes.ok) {
      return context.next();
    }

    const docData = await fsRes.json();
    const fields = docData && docData.fields ? docData.fields : null;
    if (!fields) {
      return redirectNoCache(ADSTERRA_FALLBACK_URL, 302);
    }

    const status = readStringField(fields, 'status');
    const storedPrefix = readStringField(fields, 'prefix').replace(/^\/+|\/+$/g, '').toLowerCase();
    const requestPrefix = segments.length === 2 ? segments[0].toLowerCase() : '';
    const prefixMatches = requestPrefix === '' || storedPrefix === requestPrefix;

    if (status !== 'active' || !prefixMatches) {
      return redirectNoCache(ADSTERRA_FALLBACK_URL, 302);
    }

    const targetUrl = buildTargetUrl(fields);
    if (!targetUrl) {
      return redirectNoCache(ADSTERRA_FALLBACK_URL, 302);
    }

    const redirectCode = readIntField(fields, 'redirectCode', 302) === 301 ? 301 : 302;

    if (env && env.CERITALINK_WEBHOOK_BASE) {
      const ua = request.headers.get('user-agent') || '';
      context.waitUntil(
        fetch(`${env.CERITALINK_WEBHOOK_BASE.replace(/\/+$/, '')}/api/track/${encodeURIComponent(candidateSlug)}`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            referrer: request.headers.get('referer') || 'Direct',
            userAgent: ua,
            country: (request.cf && request.cf.country) || 'ID',
            sourceType: url.searchParams.get('src') === 'qr' ? 'qr' : 'cloudflare',
          }),
        }).catch(() => {})
      );
    }

    return redirectNoCache(targetUrl, redirectCode);
  } catch {
    return context.next();
  }
}
