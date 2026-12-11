import 'dotenv/config';
import express, { NextFunction, Request, Response } from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const ALLOWED_OWNER_EMAIL = 'irhamnury@gmail.com';

interface FirebaseAppletConfig {
  apiKey?: string;
}

function loadFirebaseApiKey(): string {
  try {
    const configPath = path.resolve(__dirname, 'firebase-applet-config.json');
    const raw = fs.readFileSync(configPath, 'utf-8');
    const parsed = JSON.parse(raw) as FirebaseAppletConfig;
    return parsed.apiKey || '';
  } catch {
    return '';
  }
}

const FIREBASE_API_KEY = loadFirebaseApiKey();

interface AuthenticatedRequest extends Request {
  ownerUid?: string;
  ownerEmail?: string;
}

async function requireOwnerAuth(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
): Promise<void> {
  const authHeader = req.headers.authorization || '';
  const match = /^Bearer\s+(.+)$/i.exec(authHeader);
  if (!match || !match[1]) {
    res.status(401).json({ error: 'Autentikasi diperlukan. Silakan masuk terlebih dahulu.' });
    return;
  }

  if (!FIREBASE_API_KEY) {
    res.status(500).json({ error: 'Konfigurasi Firebase API key tidak ditemukan di server.' });
    return;
  }

  try {
    const verifyRes = await fetch(
      `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(FIREBASE_API_KEY)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ idToken: match[1] }),
      }
    );

    if (!verifyRes.ok) {
      res.status(401).json({ error: 'Sesi login tidak valid atau telah kedaluwarsa.' });
      return;
    }

    const payload = (await verifyRes.json()) as {
      users?: Array<{
        localId?: string;
        email?: string;
        emailVerified?: boolean;
      }>;
    };

    const account = payload.users?.[0];
    if (
      !account ||
      !account.localId ||
      !account.emailVerified ||
      (account.email || '').toLowerCase() !== ALLOWED_OWNER_EMAIL
    ) {
      res.status(403).json({
        error: 'Akses ditolak. Aplikasi ini dikunci khusus untuk akun pemilik.',
      });
      return;
    }

    req.ownerUid = account.localId;
    req.ownerEmail = account.email;
    next();
  } catch {
    res.status(401).json({ error: 'Gagal memverifikasi sesi login.' });
  }
}

interface CachedLink {
  linkId: string;
  ownerId: string;
  slug: string;
  prefix: string;
  destinationUrl: string;
  redirectCode: 301 | 302;
  status: 'active' | 'paused';
  utmSource: string;
  utmMedium: string;
  utmCampaign: string;
  utmContent: string;
}

interface PendingClick {
  id: string;
  linkId: string;
  ownerId: string;
  slug: string;
  referrer: string;
  device: 'Desktop' | 'Mobile' | 'Tablet';
  browser: string;
  os: string;
  country: string;
  sourceType: 'redirect' | 'qr' | 'cloudflare' | 'test';
  occurredAtIso: string;
}

const SLUG_REGEX = /^[a-zA-Z0-9_-]+(\.mp4)?$/;
const ID_REGEX = /^[a-zA-Z0-9_-]{1,128}$/;
const STATIC_ASSET_REGEX = /\.(js|mjs|css|map|png|jpe?g|gif|svg|ico|webp|woff2?|ttf|eot|json|xml|txt|html|pdf|webmanifest)$/i;

const activeLinksBySlug = new Map<string, CachedLink>();
const pendingClicks: PendingClick[] = [];
const MAX_PENDING_CLICKS = 500;

function isValidHttpUrl(raw: string): boolean {
  try {
    const parsed = new URL(raw);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

function validateSafeGitlabHost(rawHost: string): string {
  const parsed = new URL(rawHost.trim());
  if (parsed.protocol !== 'https:') {
    throw new Error('Host GitLab wajib menggunakan protokol HTTPS.');
  }
  const hostname = parsed.hostname.toLowerCase();
  const forbiddenHosts = ['localhost', '127.0.0.1', '0.0.0.0', '::1', '169.254.169.254'];
  if (
    forbiddenHosts.includes(hostname) ||
    hostname.endsWith('.local') ||
    hostname.endsWith('.internal') ||
    /^10\./.test(hostname) ||
    /^192\.168\./.test(hostname) ||
    /^172\.(1[6-9]|2\d|3[0-1])\./.test(hostname) ||
    /^169\.254\./.test(hostname)
  ) {
    throw new Error('Host GitLab tidak diizinkan mengarah ke alamat jaringan internal.');
  }
  return `${parsed.protocol}//${parsed.host}`;
}

function parseUserAgent(ua: string): {
  device: 'Desktop' | 'Mobile' | 'Tablet';
  browser: string;
  os: string;
} {
  const lower = ua.toLowerCase();
  let device: 'Desktop' | 'Mobile' | 'Tablet' = 'Desktop';
  if (/ipad|tablet|playbook|silk/.test(lower)) {
    device = 'Tablet';
  } else if (/mobile|iphone|ipod|android.*mobile|windows phone/.test(lower)) {
    device = 'Mobile';
  }

  let browser = 'Lainnya';
  if (lower.includes('edg/')) browser = 'Edge';
  else if (lower.includes('opr/') || lower.includes('opera')) browser = 'Opera';
  else if (lower.includes('chrome/') && !lower.includes('edg/')) browser = 'Chrome';
  else if (lower.includes('safari/') && !lower.includes('chrome/')) browser = 'Safari';
  else if (lower.includes('firefox/')) browser = 'Firefox';

  let os = 'Lainnya';
  if (lower.includes('windows')) os = 'Windows';
  else if (lower.includes('android')) os = 'Android';
  else if (lower.includes('iphone') || lower.includes('ipad') || lower.includes('ios')) os = 'iOS';
  else if (lower.includes('mac os') || lower.includes('macintosh')) os = 'macOS';
  else if (lower.includes('linux')) os = 'Linux';

  return { device, browser, os };
}

function normalizeReferrer(rawRef: string | undefined): string {
  if (!rawRef) return 'Direct';
  const lower = rawRef.toLowerCase();
  if (lower.includes('instagram.com') || lower.includes('l.instagram.com')) return 'Instagram';
  if (lower.includes('facebook.com') || lower.includes('fb.com') || lower.includes('m.facebook.com')) return 'Facebook';
  if (lower.includes('t.co') || lower.includes('twitter.com') || lower.includes('x.com')) return 'X / Twitter';
  if (lower.includes('wa.me') || lower.includes('whatsapp.com')) return 'WhatsApp';
  if (lower.includes('google.')) return 'Google Search';
  if (lower.includes('tiktok.com')) return 'TikTok';
  if (lower.includes('youtube.com') || lower.includes('youtu.be')) return 'YouTube';
  if (lower.includes('linkedin.com')) return 'LinkedIn';
  if (lower.includes('ceritakehidupan.web.id')) return 'ceritakehidupan.web.id';
  try {
    const parsed = new URL(rawRef);
    return parsed.hostname.slice(0, 80);
  } catch {
    return 'Direct';
  }
}

function buildDestinationWithUtm(link: CachedLink): string {
  try {
    const target = new URL(link.destinationUrl);
    if (link.utmSource && !target.searchParams.has('utm_source')) {
      target.searchParams.set('utm_source', link.utmSource);
    }
    if (link.utmMedium && !target.searchParams.has('utm_medium')) {
      target.searchParams.set('utm_medium', link.utmMedium);
    }
    if (link.utmCampaign && !target.searchParams.has('utm_campaign')) {
      target.searchParams.set('utm_campaign', link.utmCampaign);
    }
    if (link.utmContent && !target.searchParams.has('utm_content')) {
      target.searchParams.set('utm_content', link.utmContent);
    }
    return target.toString();
  } catch {
    return link.destinationUrl;
  }
}

function enqueueClick(click: PendingClick) {
  if (pendingClicks.length >= MAX_PENDING_CLICKS) {
    pendingClicks.shift();
  }
  pendingClicks.push(click);
}

async function startServer() {
  const app = express();
  app.set('trust proxy', true);
  app.use(express.json({ limit: '1mb' }));

  // App metadata (for generating accurate Cloudflare Worker webhook URLs)
  app.get('/api/app-info', requireOwnerAuth, (_req: AuthenticatedRequest, res: Response) => {
    res.json({
      appUrl: process.env.APP_URL || '',
      hasServerGitlabToken: Boolean(process.env.GITLAB_TOKEN && process.env.GITLAB_TOKEN.trim().length > 0),
    });
  });

  // Sync active links into transient in-memory map for live /go/:slug preview redirects
  app.post('/api/public-links/sync', requireOwnerAuth, (req: AuthenticatedRequest, res: Response) => {
    const ownerId = req.ownerUid || '';
    const { links } = req.body ?? {};
    if (!ID_REGEX.test(ownerId) || !Array.isArray(links)) {
      res.status(400).json({ error: 'Payload sinkronisasi tautan tidak valid.' });
      return;
    }

    // Remove previous entries belonging to this owner before refreshing
    for (const [key, val] of activeLinksBySlug.entries()) {
      if (val.ownerId === ownerId) {
        activeLinksBySlug.delete(key);
      }
    }

    let synced = 0;
    for (const item of links.slice(0, 500)) {
      if (
        item &&
        typeof item.linkId === 'string' &&
        ID_REGEX.test(item.linkId) &&
        typeof item.slug === 'string' &&
        item.slug.length <= 80 &&
        SLUG_REGEX.test(item.slug) &&
        typeof item.destinationUrl === 'string' &&
        isValidHttpUrl(item.destinationUrl)
      ) {
        activeLinksBySlug.set(item.slug.toLowerCase(), {
          linkId: item.linkId,
          ownerId,
          slug: item.slug,
          prefix: typeof item.prefix === 'string' ? item.prefix.slice(0, 32) : '',
          destinationUrl: item.destinationUrl.slice(0, 2048),
          redirectCode: item.redirectCode === 301 ? 301 : 302,
          status: item.status === 'paused' ? 'paused' : 'active',
          utmSource: typeof item.utmSource === 'string' ? item.utmSource.slice(0, 100) : '',
          utmMedium: typeof item.utmMedium === 'string' ? item.utmMedium.slice(0, 100) : '',
          utmCampaign: typeof item.utmCampaign === 'string' ? item.utmCampaign.slice(0, 100) : '',
          utmContent: typeof item.utmContent === 'string' ? item.utmContent.slice(0, 100) : '',
        });
        synced += 1;
      }
    }

    res.json({ ok: true, synced });
  });

  // Cloudflare Pages Function / Worker click beacon endpoint
  app.post('/api/track/:slug', (req: Request, res: Response) => {
    const slug = String(req.params.slug || '');
    if (slug.length > 80 || !SLUG_REGEX.test(slug)) {
      res.status(400).json({ error: 'Slug tidak valid.' });
      return;
    }

    const entry = activeLinksBySlug.get(slug.toLowerCase());
    if (!entry) {
      res.status(202).json({ ok: true, queued: false });
      return;
    }

    const body = req.body ?? {};
    const uaInfo = parseUserAgent(
      typeof body.userAgent === 'string' ? body.userAgent : String(req.headers['user-agent'] || '')
    );

    const allowedDevices = ['Desktop', 'Mobile', 'Tablet'];
    const device = allowedDevices.includes(body.device) ? body.device : uaInfo.device;
    const allowedSourceTypes = ['redirect', 'qr', 'cloudflare', 'test'];
    const sourceType = allowedSourceTypes.includes(body.sourceType) ? body.sourceType : 'cloudflare';

    enqueueClick({
      id: `${String(9999999999999 - Date.now()).padStart(13, '0')}_${Math.random().toString(36).slice(2, 8)}`,
      linkId: entry.linkId,
      ownerId: entry.ownerId,
      slug: entry.slug,
      referrer: normalizeReferrer(typeof body.referrer === 'string' ? body.referrer : req.get('referer')),
      device,
      browser: typeof body.browser === 'string' ? body.browser.slice(0, 48) : uaInfo.browser,
      os: typeof body.os === 'string' ? body.os.slice(0, 48) : uaInfo.os,
      country:
        typeof body.country === 'string'
          ? body.country.slice(0, 64)
          : String(req.headers['cf-ipcountry'] || 'Indonesia').slice(0, 64),
      sourceType,
      occurredAtIso: new Date().toISOString(),
    });

    res.json({ ok: true, queued: true });
  });

  // Fetch & acknowledge pending buffered clicks for authenticated owner
  app.get('/api/clicks/pending', requireOwnerAuth, (req: AuthenticatedRequest, res: Response) => {
    const ownerId = req.ownerUid || '';
    if (!ID_REGEX.test(ownerId)) {
      res.status(400).json({ error: 'ownerId tidak valid.' });
      return;
    }
    const items = pendingClicks.filter((c) => c.ownerId === ownerId).slice(0, 50);
    res.json({ clicks: items });
  });

  app.post('/api/clicks/ack', requireOwnerAuth, (req: AuthenticatedRequest, res: Response) => {
    const ownerId = req.ownerUid || '';
    const { ids } = req.body ?? {};
    if (!ID_REGEX.test(ownerId) || !Array.isArray(ids)) {
      res.status(400).json({ error: 'Payload ack tidak valid.' });
      return;
    }
    const idSet = new Set(ids.filter((id): id is string => typeof id === 'string'));
    for (let i = pendingClicks.length - 1; i >= 0; i -= 1) {
      if (pendingClicks[i].ownerId === ownerId && idSet.has(pendingClicks[i].id)) {
        pendingClicks.splice(i, 1);
      }
    }
    res.json({ ok: true });
  });

  // Live short link redirect routes (supports both root /:slug and legacy /go/:slug)
  const handleRedirectMatch = (req: Request, res: Response, next: NextFunction) => {
    const reqPath = req.path || '';
    if (
      !reqPath ||
      reqPath === '/' ||
      reqPath === '/index.html' ||
      reqPath.startsWith('/api/') ||
      reqPath.startsWith('/assets/') ||
      reqPath.startsWith('/src/') ||
      reqPath.startsWith('/@') ||
      reqPath.startsWith('/node_modules/') ||
      reqPath.startsWith('/__') ||
      STATIC_ASSET_REGEX.test(reqPath)
    ) {
      next();
      return;
    }

    const slug = String(req.params.slug || '');
    if (slug.length > 80 || !SLUG_REGEX.test(slug)) {
      next();
      return;
    }

    const entry = activeLinksBySlug.get(slug.toLowerCase());
    if (!entry || entry.status !== 'active') {
      next();
      return;
    }

    const uaInfo = parseUserAgent(String(req.headers['user-agent'] || ''));
    const viaQr = req.query.src === 'qr';
    enqueueClick({
      id: `${String(9999999999999 - Date.now()).padStart(13, '0')}_${Math.random().toString(36).slice(2, 8)}`,
      linkId: entry.linkId,
      ownerId: entry.ownerId,
      slug: entry.slug,
      referrer: normalizeReferrer(req.get('referer')),
      device: uaInfo.device,
      browser: uaInfo.browser,
      os: uaInfo.os,
      country: String(req.headers['cf-ipcountry'] || 'Indonesia').slice(0, 64),
      sourceType: viaQr ? 'qr' : 'redirect',
      occurredAtIso: new Date().toISOString(),
    });

    const destination = buildDestinationWithUtm(entry);
    res.set('Cache-Control', 'no-store, no-cache, must-revalidate, max-age=0');
    res.redirect(entry.redirectCode, destination);
  };

  app.get('/go/:slug', handleRedirectMatch);
  app.get('/:slug', handleRedirectMatch);

  // GitLab API v4 connection verification proxy
  app.post('/api/gitlab/test', requireOwnerAuth, async (req: AuthenticatedRequest, res: Response) => {
    try {
      const { gitlabHost, projectId, token } = req.body ?? {};
      const resolvedToken =
        typeof token === 'string' && token.trim().length > 0
          ? token.trim()
          : (process.env.GITLAB_TOKEN || '').trim();

      if (!resolvedToken) {
        res.status(400).json({ error: 'Token GitLab (Personal Access Token) wajib diisi.' });
        return;
      }
      if (typeof projectId !== 'string' || projectId.trim().length === 0 || projectId.length > 120) {
        res.status(400).json({ error: 'Project ID atau path repositori GitLab tidak valid.' });
        return;
      }

      const safeHost = validateSafeGitlabHost(
        typeof gitlabHost === 'string' && gitlabHost.trim() ? gitlabHost : 'https://gitlab.com'
      );

      const apiUrl = `${safeHost}/api/v4/projects/${encodeURIComponent(projectId.trim())}`;
      const glRes = await fetch(apiUrl, {
        headers: {
          'PRIVATE-TOKEN': resolvedToken,
          Accept: 'application/json',
        },
      });

      if (!glRes.ok) {
        const errText = await glRes.text();
        res.status(glRes.status).json({
          error: `GitLab menolak koneksi (${glRes.status}): ${errText.slice(0, 180)}`,
        });
        return;
      }

      const project = (await glRes.json()) as {
        id: number;
        name_with_namespace?: string;
        path_with_namespace?: string;
        default_branch?: string;
        web_url?: string;
        visibility?: string;
      };

      res.json({
        ok: true,
        projectId: String(project.id),
        projectName: project.name_with_namespace || project.path_with_namespace || projectId,
        defaultBranch: project.default_branch || 'main',
        webUrl: project.web_url || '',
        visibility: project.visibility || 'private',
      });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Gagal terhubung ke GitLab API.',
      });
    }
  });

  // GitLab API v4 direct repository commit proxy (auto-triggers Cloudflare Pages deploy)
  app.post('/api/gitlab/commit', requireOwnerAuth, async (req: AuthenticatedRequest, res: Response) => {
    try {
      const { gitlabHost, projectId, branch, token, commitMessage, files } = req.body ?? {};
      const resolvedToken =
        typeof token === 'string' && token.trim().length > 0
          ? token.trim()
          : (process.env.GITLAB_TOKEN || '').trim();

      if (!resolvedToken) {
        res.status(400).json({ error: 'Token GitLab (Personal Access Token) wajib diisi.' });
        return;
      }
      if (typeof projectId !== 'string' || projectId.trim().length === 0 || projectId.length > 120) {
        res.status(400).json({ error: 'Project ID GitLab tidak valid.' });
        return;
      }
      if (typeof branch !== 'string' || branch.trim().length === 0 || branch.length > 64) {
        res.status(400).json({ error: 'Nama branch GitLab tidak valid.' });
        return;
      }
      if (!Array.isArray(files) || files.length === 0 || files.length > 5) {
        res.status(400).json({ error: 'Daftar file untuk commit tidak valid.' });
        return;
      }

      const safeHost = validateSafeGitlabHost(
        typeof gitlabHost === 'string' && gitlabHost.trim() ? gitlabHost : 'https://gitlab.com'
      );
      const encodedProject = encodeURIComponent(projectId.trim());
      const cleanBranch = branch.trim();

      const actions: Array<{
        action: 'create' | 'update';
        file_path: string;
        content: string;
      }> = [];

      for (const f of files) {
        if (
          !f ||
          typeof f.filePath !== 'string' ||
          typeof f.content !== 'string' ||
          f.filePath.trim().length === 0 ||
          f.filePath.includes('..') ||
          f.filePath.startsWith('/')
        ) {
          res.status(400).json({ error: 'Path file GitLab tidak valid.' });
          return;
        }
        const cleanPath = f.filePath.trim();
        const checkUrl = `${safeHost}/api/v4/projects/${encodedProject}/repository/files/${encodeURIComponent(
          cleanPath
        )}?ref=${encodeURIComponent(cleanBranch)}`;

        const checkRes = await fetch(checkUrl, {
          method: 'HEAD',
          headers: { 'PRIVATE-TOKEN': resolvedToken },
        });

        actions.push({
          action: checkRes.ok ? 'update' : 'create',
          file_path: cleanPath,
          content: f.content,
        });
      }

      const commitUrl = `${safeHost}/api/v4/projects/${encodedProject}/repository/commits`;
      const glRes = await fetch(commitUrl, {
        method: 'POST',
        headers: {
          'PRIVATE-TOKEN': resolvedToken,
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: JSON.stringify({
          branch: cleanBranch,
          commit_message:
            typeof commitMessage === 'string' && commitMessage.trim().length > 0
              ? commitMessage.trim().slice(0, 220)
              : 'chore(links): update short links untuk ceritakehidupan.web.id',
          actions,
        }),
      });

      if (!glRes.ok) {
        const errText = await glRes.text();
        res.status(glRes.status).json({
          error: `GitLab commit gagal (${glRes.status}): ${errText.slice(0, 220)}`,
        });
        return;
      }

      const commitData = (await glRes.json()) as {
        id: string;
        short_id: string;
        web_url?: string;
        created_at?: string;
      };

      res.json({
        ok: true,
        commitId: commitData.id,
        shortId: commitData.short_id,
        webUrl: commitData.web_url || '',
        createdAt: commitData.created_at || new Date().toISOString(),
      });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Gagal mengirim commit ke GitLab.',
      });
    }
  });

  // Vite dev middleware vs static production build
  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req: Request, res: Response) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  const PORT = 3000;
  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Server running on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
