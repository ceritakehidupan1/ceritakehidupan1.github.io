import { ADSTERRA_FALLBACK_URL, type ShortLink } from '../types';

export function normalizePrefix(prefix: string): string {
  return prefix.trim().replace(/^\/+|\/+$/g, '');
}

export function formatShortPath(prefix: string, slug: string): string {
  const cleanPrefix = normalizePrefix(prefix);
  return cleanPrefix ? `/${cleanPrefix}/${slug}` : `/${slug}`;
}

export function buildShortUrl(domain: string, prefix: string, slug: string): string {
  const cleanDomain = (domain || 'ceritakehidupan.web.id').trim().replace(/^https?:\/\//i, '').replace(/\/+$/, '');
  return `https://${cleanDomain}${formatShortPath(prefix, slug)}`;
}

export function buildDestinationWithUtm(link: Pick<
  ShortLink,
  'destinationUrl' | 'utmSource' | 'utmMedium' | 'utmCampaign' | 'utmContent'
>): string {
  try {
    const url = new URL(link.destinationUrl);
    if (link.utmSource && !url.searchParams.has('utm_source')) {
      url.searchParams.set('utm_source', link.utmSource);
    }
    if (link.utmMedium && !url.searchParams.has('utm_medium')) {
      url.searchParams.set('utm_medium', link.utmMedium);
    }
    if (link.utmCampaign && !url.searchParams.has('utm_campaign')) {
      url.searchParams.set('utm_campaign', link.utmCampaign);
    }
    if (link.utmContent && !url.searchParams.has('utm_content')) {
      url.searchParams.set('utm_content', link.utmContent);
    }
    return url.toString();
  } catch {
    return link.destinationUrl;
  }
}

export function generateCloudflareRedirectsFile(
  links: ShortLink[],
  domain = 'ceritakehidupan.web.id'
): string {
  const activeLinks = links.filter((l) => l.status === 'active');
  const header = [
    `# Cloudflare Pages _redirects untuk ${domain}`,
    `# Dihasilkan otomatis oleh CeritaLink (${new Date().toISOString()})`,
    `# Total tautan aktif: ${activeLinks.length}`,
    `# Catatan: Redirect fallback slug acak/tidak dikenal ke Adsterra ditangani otomatis oleh functions/[[path]].js`,
    '',
  ];

  if (activeLinks.length === 0) {
    return [...header, '# Belum ada tautan aktif.'].join('\n');
  }

  const lines = activeLinks.map((link) => {
    const shortPath = formatShortPath(link.prefix, link.slug);
    const target = buildDestinationWithUtm(link);
    return `${shortPath} ${target} ${link.redirectCode}`;
  });

  return [...header, ...lines, ''].join('\n');
}

export function generateCloudflareFunctionCode(
  links: ShortLink[],
  options: {
    domain: string;
    defaultPrefix: string;
    analyticsWebhookBaseUrl: string;
  }
): string {
  const activeLinks = links.filter((l) => l.status === 'active');
  const routeMap: Record<string, { url: string; code: 301 | 302; slug: string }> = {};

  for (const link of activeLinks) {
    const key = formatShortPath(link.prefix, link.slug).toLowerCase();
    routeMap[key] = {
      url: buildDestinationWithUtm(link),
      code: link.redirectCode,
      slug: link.slug,
    };
  }

  const webhookBase = options.analyticsWebhookBaseUrl
    ? options.analyticsWebhookBaseUrl.replace(/\/+$/, '')
    : 'https://YOUR_ANALYTICS_ENDPOINT';

  return `/**
 * Cloudflare Pages Function / Edge Redirector untuk ${options.domain}
 * Simpan file ini di repositori GitLab Anda (functions/[[path]].js)
 * Mendukung slug root (/slug dan /slug.mp4) serta fallback DirectLink Adsterra.
 */

const SHORT_LINKS = ${JSON.stringify(routeMap, null, 2)};

const ANALYTICS_WEBHOOK_BASE = ${JSON.stringify(webhookBase)};
const ADSTERRA_FALLBACK_URL = ${JSON.stringify(ADSTERRA_FALLBACK_URL)};
const STATIC_ASSET_REGEX = /\\.(js|mjs|css|map|png|jpe?g|gif|svg|ico|webp|woff2?|ttf|eot|json|xml|txt|html|pdf|webmanifest)$/i;

function detectDevice(ua) {
  const lower = (ua || '').toLowerCase();
  if (/ipad|tablet|playbook|silk/.test(lower)) return 'Tablet';
  if (/mobile|iphone|ipod|android.*mobile/.test(lower)) return 'Mobile';
  return 'Desktop';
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

export async function onRequestGet(context) {
  const { request, env } = context;
  const url = new URL(request.url);
  const pathKey = url.pathname.replace(/\\/+$/, '').toLowerCase();

  if (
    !pathKey ||
    pathKey === '/' ||
    pathKey.startsWith('/assets/') ||
    pathKey.startsWith('/src/') ||
    pathKey.startsWith('/api/') ||
    pathKey.startsWith('/__') ||
    pathKey.startsWith('/@') ||
    STATIC_ASSET_REGEX.test(pathKey)
  ) {
    return context.next();
  }

  const match = SHORT_LINKS[pathKey];

  if (!match) {
    return redirectNoCache(ADSTERRA_FALLBACK_URL, 302);
  }

  const webhookBase = env?.CERITALINK_WEBHOOK_BASE || ANALYTICS_WEBHOOK_BASE;
  if (webhookBase && !webhookBase.includes('YOUR_ANALYTICS_ENDPOINT')) {
    const ua = request.headers.get('user-agent') || '';
    const payload = {
      referrer: request.headers.get('referer') || 'Direct',
      device: detectDevice(ua),
      userAgent: ua,
      country: request.cf?.country || 'ID',
      sourceType: url.searchParams.get('src') === 'qr' ? 'qr' : 'cloudflare',
    };

    context.waitUntil(
      fetch(\`\${webhookBase}/api/track/\${encodeURIComponent(match.slug)}\`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      }).catch(() => {})
    );
  }

  return redirectNoCache(match.url, match.code || 302);
}
`;
}

export function generateStandaloneWorkerCode(
  links: ShortLink[],
  options: {
    domain: string;
    analyticsWebhookBaseUrl: string;
  }
): string {
  const activeLinks = links.filter((l) => l.status === 'active');
  const routeMap: Record<string, { url: string; code: 301 | 302; slug: string }> = {};

  for (const link of activeLinks) {
    const key = formatShortPath(link.prefix, link.slug).toLowerCase();
    routeMap[key] = {
      url: buildDestinationWithUtm(link),
      code: link.redirectCode,
      slug: link.slug,
    };
  }

  const webhookBase = options.analyticsWebhookBaseUrl
    ? options.analyticsWebhookBaseUrl.replace(/\/+$/, '')
    : 'https://YOUR_ANALYTICS_ENDPOINT';

  return `/**
 * Cloudflare Worker (_worker.js) untuk ${options.domain}
 * Mendukung slug root (/slug dan /slug.mp4) serta fallback DirectLink Adsterra.
 */

const SHORT_LINKS = ${JSON.stringify(routeMap, null, 2)};
const ANALYTICS_WEBHOOK_BASE = ${JSON.stringify(webhookBase)};
const ADSTERRA_FALLBACK_URL = ${JSON.stringify(ADSTERRA_FALLBACK_URL)};
const STATIC_ASSET_REGEX = /\\.(js|mjs|css|map|png|jpe?g|gif|svg|ico|webp|woff2?|ttf|eot|json|xml|txt|html|pdf|webmanifest)$/i;

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    const pathKey = url.pathname.replace(/\\/+$/, '').toLowerCase();

    if (
      !pathKey ||
      pathKey === '/' ||
      pathKey.startsWith('/assets/') ||
      pathKey.startsWith('/src/') ||
      pathKey.startsWith('/api/') ||
      pathKey.startsWith('/__') ||
      pathKey.startsWith('/@') ||
      STATIC_ASSET_REGEX.test(pathKey)
    ) {
      return env?.ASSETS ? env.ASSETS.fetch(request) : new Response('Not Found', { status: 404 });
    }

    const match = SHORT_LINKS[pathKey];

    if (!match) {
      return new Response(null, {
        status: 302,
        headers: {
          Location: ADSTERRA_FALLBACK_URL,
          'Cache-Control': 'no-store, no-cache, must-revalidate, max-age=0',
        },
      });
    }

    const webhookBase = env?.CERITALINK_WEBHOOK_BASE || ANALYTICS_WEBHOOK_BASE;
    if (webhookBase && !webhookBase.includes('YOUR_ANALYTICS_ENDPOINT')) {
      const ua = request.headers.get('user-agent') || '';
      ctx.waitUntil(
        fetch(\`\${webhookBase}/api/track/\${encodeURIComponent(match.slug)}\`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            referrer: request.headers.get('referer') || 'Direct',
            userAgent: ua,
            country: request.cf?.country || 'ID',
            sourceType: url.searchParams.get('src') === 'qr' ? 'qr' : 'cloudflare',
          }),
        }).catch(() => {})
      );
    }

    return new Response(null, {
      status: match.code || 302,
      headers: {
        Location: match.url,
        'Cache-Control': 'no-store, no-cache, must-revalidate, max-age=0',
      },
    });
  },
};
`;
}

export function generateLinksCsv(links: ShortLink[]): string {
  const escape = (val: string | number | boolean) => {
    const str = String(val ?? '');
    if (str.includes(',') || str.includes('"') || str.includes('\n')) {
      return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
  };

  const headers = [
    'Short URL',
    'Slug',
    'Prefix',
    'Destination URL',
    'Title',
    'Category',
    'Status',
    'HTTP Code',
    'Total Clicks',
    'UTM Source',
    'UTM Medium',
    'UTM Campaign',
    'Synced to GitLab',
  ];

  const rows = links.map((l) => [
    buildShortUrl(l.domain, l.prefix, l.slug),
    l.slug,
    l.prefix,
    buildDestinationWithUtm(l),
    l.title,
    l.category,
    l.status,
    l.redirectCode,
    l.clickCount,
    l.utmSource,
    l.utmMedium,
    l.utmCampaign,
    l.syncedToGitlab ? 'Ya' : 'Belum',
  ]);

  return [headers.map(escape).join(','), ...rows.map((r) => r.map(escape).join(','))].join('\n');
}
