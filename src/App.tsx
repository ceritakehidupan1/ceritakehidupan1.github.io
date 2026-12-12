import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { User, onAuthStateChanged } from 'firebase/auth';
import {
  collection,
  doc,
  getDoc,
  getDocs,
  increment,
  limit,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import {
  BarChart3,
  Check,
  ChevronDown,
  ChevronRight,
  Copy,
  CopyPlus,
  ExternalLink,
  GitBranch,
  Link2,
  LogOut,
  Menu,
  Pause,
  Pencil,
  Play,
  Plus,
  QrCode,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import { AnalyticsView } from './components/AnalyticsView';
import { AuthGate } from './components/AuthGate';
import { ErrorBoundary } from './components/ErrorBoundary';
import { GitLabCloudflareView } from './components/GitLabCloudflareView';
import { LinkFormModal } from './components/LinkFormModal';
import { QrCodeModal } from './components/QrCodeModal';
import {
  OperationType,
  auth,
  db,
  firebaseApiKey,
  handleFirestoreError,
  signInWithGoogle,
  signOutUser,
} from './firebase';
import {
  ADSTERRA_FALLBACK_URL,
  SCHEMA_LIMITS,
  type ClickEvent,
  type DeviceType,
  type LinkFormPayload,
  type ShortLink,
  type SyncLog,
  type UserProfile,
  type WorkspaceTab,
} from './types';
import {
  buildDestinationWithUtm,
  buildShortUrl,
  formatShortPath,
  normalizePrefix,
} from './utils/cloudflareGenerator';

function generateReverseTimeId(prefix = ''): string {
  const rev = String(9999999999999 - Date.now()).padStart(13, '0');
  const rand = Math.random().toString(36).slice(2, 8);
  return prefix ? `${prefix}_${rev}_${rand}` : `${rev}_${rand}`;
}

function generateUniqueSlug(existingSlugs: string[], withMp4 = false): string {
  const chars = 'abcdefghjkmnpqrstuvwxyz23456789';
  const taken = new Set(existingSlugs.map((s) => s.toLowerCase()));
  for (let attempt = 0; attempt < 25; attempt += 1) {
    let base = '';
    for (let i = 0; i < 6; i += 1) {
      base += chars.charAt(Math.floor(Math.random() * chars.length));
    }
    const candidate = withMp4 ? `${base}.mp4` : base;
    if (!taken.has(candidate.toLowerCase())) {
      return candidate;
    }
  }
  const fallback = `${Date.now().toString(36).slice(-6)}`;
  return withMp4 ? `${fallback}.mp4` : fallback;
}

function detectClientDeviceInfo(): {
  device: DeviceType;
  browser: string;
  os: string;
} {
  const ua = navigator.userAgent.toLowerCase();
  let device: DeviceType = 'Desktop';
  if (/ipad|tablet/.test(ua)) device = 'Tablet';
  else if (/mobile|iphone|android/.test(ua)) device = 'Mobile';

  let browser = 'Chrome';
  if (ua.includes('edg/')) browser = 'Edge';
  else if (ua.includes('firefox/')) browser = 'Firefox';
  else if (ua.includes('safari/') && !ua.includes('chrome/')) browser = 'Safari';

  let os = 'Windows';
  if (ua.includes('mac')) os = 'macOS';
  else if (ua.includes('android')) os = 'Android';
  else if (ua.includes('iphone') || ua.includes('ipad')) os = 'iOS';
  else if (ua.includes('linux')) os = 'Linux';

  return { device, browser, os };
}

const ALLOWED_OWNER_EMAIL = 'irhamnury@gmail.com';

function WorkspaceApp() {
  const [authReady, setAuthReady] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  const [authError, setAuthError] = useState<string | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [links, setLinks] = useState<ShortLink[]>([]);
  const [clickEvents, setClickEvents] = useState<ClickEvent[]>([]);
  const [syncLogs, setSyncLogs] = useState<SyncLog[]>([]);
  const [loadingData, setLoadingData] = useState(false);

  const [activeTab, setActiveTab] = useState<WorkspaceTab>('links');
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'paused'>('all');
  const [selectedAnalyticsLinkId, setSelectedAnalyticsLinkId] = useState<string>('all');

  const [formModalOpen, setFormModalOpen] = useState(false);
  const [editingLink, setEditingLink] = useState<ShortLink | null>(null);
  const [qrLink, setQrLink] = useState<ShortLink | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [copiedGroupKey, setCopiedGroupKey] = useState<string | null>(null);
  const [duplicatingId, setDuplicatingId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [bannerMessage, setBannerMessage] = useState<string | null>(null);
  const [seedingSample, setSeedingSample] = useState(false);
  const [viewMode, setViewMode] = useState<'grouped' | 'table'>('grouped');
  const [collapsedGroups, setCollapsedGroups] = useState<Record<string, boolean>>({});

  const notFoundSlug = useMemo(() => {
    const params = new URLSearchParams(window.location.search);
    return params.get('notFound');
  }, []);

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, async (firebaseUser) => {
      if (firebaseUser) {
        const email = (firebaseUser.email || '').toLowerCase();
        if (!firebaseUser.emailVerified || email !== ALLOWED_OWNER_EMAIL) {
          await signOutUser();
          setUser(null);
          setProfile(null);
          setLinks([]);
          setClickEvents([]);
          setSyncLogs([]);
          setAuthError(
            'Akses ditolak. Akun Anda tidak memiliki izin untuk masuk ke ruang kerja ini.'
          );
          setAuthReady(true);
          return;
        }
        setAuthError(null);
      }
      setUser(firebaseUser);
      setAuthReady(true);
    });
    return unsubscribe;
  }, []);

  const authFetch = useCallback(async (input: RequestInfo | URL, init?: RequestInit) => {
    const currentUser = auth.currentUser;
    if (!currentUser) {
      throw new Error('Sesi pengguna tidak aktif.');
    }
    const idToken = await currentUser.getIdToken();
    const headers = new Headers(init?.headers);
    headers.set('Authorization', `Bearer ${idToken}`);
    headers.set('X-Firebase-Api-Key', firebaseApiKey);
    return fetch(input, { ...init, headers });
  }, []);

  const syncPublicLinksToServer = useCallback(
    async (_ownerId: string, currentLinks: ShortLink[]) => {
      try {
        await authFetch('/api/public-links/sync', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            links: currentLinks.map((l) => ({
              linkId: l.id,
              slug: l.slug,
              prefix: l.prefix,
              destinationUrl: l.destinationUrl,
              redirectCode: l.redirectCode,
              status: l.status,
              utmSource: l.utmSource,
              utmMedium: l.utmMedium,
              utmCampaign: l.utmCampaign,
              utmContent: l.utmContent,
            })),
          }),
        });
      } catch {
        // Non-blocking cache sync
      }
    },
    [authFetch]
  );

  const flushBufferedClicks = useCallback(async (ownerId: string, currentLinks: ShortLink[]) => {
    try {
      const res = await authFetch('/api/clicks/pending');
      if (!res.ok) return 0;
      const data = (await res.json()) as {
        clicks?: Array<{
          id: string;
          linkId: string;
          ownerId: string;
          slug: string;
          referrer: string;
          device: DeviceType;
          browser: string;
          os: string;
          country: string;
          sourceType: 'redirect' | 'qr' | 'cloudflare' | 'test';
          occurredAtIso: string;
        }>;
      };
      const pending = data.clicks || [];
      if (pending.length === 0) return 0;

      const validLinkIds = new Set(currentLinks.map((l) => l.id));
      const actionable = pending.filter((c) => validLinkIds.has(c.linkId));
      if (actionable.length === 0) return 0;

      const batch = writeBatch(db);
      const countsPerLink = new Map<string, number>();

      for (const click of actionable) {
        const clickDocId = generateReverseTimeId('clk');
        const clickRef = doc(db, 'clickEvents', clickDocId);
        batch.set(clickRef, {
          linkId: click.linkId,
          ownerId,
          slug: click.slug,
          referrer: click.referrer,
          device: click.device,
          browser: click.browser,
          os: click.os,
          country: click.country,
          sourceType: click.sourceType,
          occurredAtIso: click.occurredAtIso,
          createdAt: serverTimestamp(),
        });
        countsPerLink.set(click.linkId, (countsPerLink.get(click.linkId) || 0) + 1);
      }

      for (const [linkId, count] of countsPerLink.entries()) {
        const linkRef = doc(db, 'links', linkId);
        batch.update(linkRef, {
          clickCount: increment(count),
          lastClickedAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }

      await batch.commit();

      await authFetch('/api/clicks/ack', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ids: pending.map((p) => p.id),
        }),
      });

      return actionable.length;
    } catch (err) {
      console.error('Gagal menyinkronkan klik tertunda:', err);
      return 0;
    }
  }, [authFetch]);

  const loadWorkspaceData = useCallback(
    async (firebaseUser: User) => {
      const uid = firebaseUser.uid;
      setLoadingData(true);
      try {
        // 1. Load or bootstrap UserProfile
        const userRef = doc(db, 'users', uid);
        let userSnap;
        try {
          userSnap = await getDoc(userRef);
        } catch (err) {
          handleFirestoreError(err, OperationType.GET, `users/${uid}`);
        }

        let resolvedProfile: UserProfile;
        if (!userSnap.exists()) {
          const initialProfile: Omit<UserProfile, 'createdAt' | 'updatedAt'> = {
            uid,
            displayName: (firebaseUser.displayName || 'Admin CeritaKehidupan').slice(0, 120),
            email: (firebaseUser.email || 'admin@ceritakehidupan.web.id').slice(0, 180),
            domain: 'ceritakehidupan.web.id',
            defaultPrefix: '',
            gitlabHost: 'https://gitlab.com',
            gitlabProjectId: '',
            gitlabBranch: 'main',
            redirectsFilePath: 'public/_redirects',
            workerFilePath: 'functions/[[path]].js',
            cloudflareMode: 'pages-functions',
          };
          try {
            await setDoc(userRef, {
              ...initialProfile,
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            });
          } catch (err) {
            handleFirestoreError(err, OperationType.CREATE, `users/${uid}`);
          }
          resolvedProfile = initialProfile;
        } else {
          resolvedProfile = userSnap.data() as UserProfile;
        }
        setProfile(resolvedProfile);

        // 2. Load ShortLinks
        let loadedLinks: ShortLink[] = [];
        try {
          const linksQuery = query(
            collection(db, 'links'),
            where('ownerId', '==', uid),
            limit(100)
          );
          const linksSnap = await getDocs(linksQuery);
          loadedLinks = linksSnap.docs.map((d) => ({
            ...(d.data() as Omit<ShortLink, 'id'>),
            id: d.id,
          }));
          loadedLinks.sort((a, b) => {
            const ta = a.createdAt?.toMillis ? a.createdAt.toMillis() : 0;
            const tb = b.createdAt?.toMillis ? b.createdAt.toMillis() : 0;
            return tb - ta;
          });
        } catch (err) {
          handleFirestoreError(err, OperationType.LIST, 'links');
        }

        // One-time migration: remove legacy /go prefix on existing profile & links
        try {
          const dropGoKey = `ceritalink_drop_go_v1_${uid}`;
          if (!localStorage.getItem(dropGoKey)) {
            const needProfileUpdate =
              normalizePrefix(resolvedProfile.defaultPrefix || '').toLowerCase() === 'go' ||
              resolvedProfile.workerFilePath === 'functions/go/[[slug]].js';

            if (needProfileUpdate) {
              const nextDefaultPrefix =
                normalizePrefix(resolvedProfile.defaultPrefix || '').toLowerCase() === 'go'
                  ? ''
                  : resolvedProfile.defaultPrefix;
              const nextWorkerPath =
                resolvedProfile.workerFilePath === 'functions/go/[[slug]].js'
                  ? 'functions/[[path]].js'
                  : resolvedProfile.workerFilePath;

              await updateDoc(userRef, {
                defaultPrefix: nextDefaultPrefix,
                workerFilePath: nextWorkerPath,
                updatedAt: serverTimestamp(),
              });
              resolvedProfile = {
                ...resolvedProfile,
                defaultPrefix: nextDefaultPrefix,
                workerFilePath: nextWorkerPath,
              };
              setProfile(resolvedProfile);
            }

            const linksWithGo = loadedLinks.filter(
              (l) => normalizePrefix(l.prefix || '').toLowerCase() === 'go'
            );
            if (linksWithGo.length > 0) {
              const migrateBatch = writeBatch(db);
              for (const item of linksWithGo.slice(0, 50)) {
                const lowerSlug = item.slug.toLowerCase();
                migrateBatch.update(doc(db, 'links', item.id), {
                  prefix: '',
                  syncedToGitlab: false,
                  updatedAt: serverTimestamp(),
                });
                migrateBatch.set(doc(db, 'publicRedirects', lowerSlug), {
                  slug: lowerSlug,
                  prefix: '',
                  destinationUrl: item.destinationUrl,
                  redirectCode: item.redirectCode === 301 ? 301 : 302,
                  status: item.status === 'paused' ? 'paused' : 'active',
                  utmSource: item.utmSource || '',
                  utmMedium: item.utmMedium || '',
                  utmCampaign: item.utmCampaign || '',
                  utmContent: item.utmContent || '',
                  updatedAt: serverTimestamp(),
                });
              }
              await migrateBatch.commit();
              loadedLinks = loadedLinks.map((l) =>
                normalizePrefix(l.prefix || '').toLowerCase() === 'go'
                  ? { ...l, prefix: '', syncedToGitlab: false }
                  : l
              );
            }

            localStorage.setItem(dropGoKey, 'done');
          }
        } catch (err) {
          console.error('Migrasi prefix /go gagal:', err);
        }

        await syncPublicLinksToServer(uid, loadedLinks);

        // Backfill existing links into /publicRedirects once so edge/SPA redirects work immediately
        try {
          const syncedKey = `ceritalink_pub_v1_${uid}`;
          const alreadySynced = new Set<string>(
            JSON.parse(localStorage.getItem(syncedKey) || '[]') as string[]
          );
          const missingSync = loadedLinks.filter((l) => !alreadySynced.has(l.slug.toLowerCase()));
          if (missingSync.length > 0) {
            const pubBatch = writeBatch(db);
            for (const item of missingSync.slice(0, 50)) {
              const lowerSlug = item.slug.toLowerCase();
              pubBatch.set(doc(db, 'publicRedirects', lowerSlug), {
                slug: lowerSlug,
                prefix: normalizePrefix(item.prefix || ''),
                destinationUrl: item.destinationUrl,
                redirectCode: item.redirectCode === 301 ? 301 : 302,
                status: item.status === 'paused' ? 'paused' : 'active',
                utmSource: item.utmSource || '',
                utmMedium: item.utmMedium || '',
                utmCampaign: item.utmCampaign || '',
                utmContent: item.utmContent || '',
                updatedAt: serverTimestamp(),
              });
              alreadySynced.add(lowerSlug);
            }
            await pubBatch.commit();
            localStorage.setItem(syncedKey, JSON.stringify(Array.from(alreadySynced)));
          }
        } catch (err) {
          console.error('Public redirect backfill gagal:', err);
        }

        const flushedCount = await flushBufferedClicks(uid, loadedLinks);

        if (flushedCount > 0) {
          // Reload links after flushing buffered clicks
          const refreshedSnap = await getDocs(
            query(collection(db, 'links'), where('ownerId', '==', uid), limit(100))
          );
          loadedLinks = refreshedSnap.docs.map((d) => ({
            ...(d.data() as Omit<ShortLink, 'id'>),
            id: d.id,
          }));
          loadedLinks.sort((a, b) => {
            const ta = a.createdAt?.toMillis ? a.createdAt.toMillis() : 0;
            const tb = b.createdAt?.toMillis ? b.createdAt.toMillis() : 0;
            return tb - ta;
          });
        }
        setLinks(loadedLinks);

        // 3. Load ClickEvents
        try {
          const clicksQuery = query(
            collection(db, 'clickEvents'),
            where('ownerId', '==', uid),
            limit(300)
          );
          const clicksSnap = await getDocs(clicksQuery);
          const loadedClicks: ClickEvent[] = clicksSnap.docs.map((d) => ({
            ...(d.data() as Omit<ClickEvent, 'id'>),
            id: d.id,
          }));
          loadedClicks.sort((a, b) => Date.parse(b.occurredAtIso) - Date.parse(a.occurredAtIso));
          setClickEvents(loadedClicks);
        } catch (err) {
          handleFirestoreError(err, OperationType.LIST, 'clickEvents');
        }

        // 4. Load SyncLogs
        try {
          const logsQuery = query(
            collection(db, 'syncLogs'),
            where('ownerId', '==', uid),
            limit(50)
          );
          const logsSnap = await getDocs(logsQuery);
          const loadedLogs: SyncLog[] = logsSnap.docs.map((d) => ({
            ...(d.data() as Omit<SyncLog, 'id'>),
            id: d.id,
          }));
          loadedLogs.sort((a, b) => {
            const ta = a.createdAt?.toMillis ? a.createdAt.toMillis() : 0;
            const tb = b.createdAt?.toMillis ? b.createdAt.toMillis() : 0;
            return tb - ta;
          });
          setSyncLogs(loadedLogs);
        } catch (err) {
          handleFirestoreError(err, OperationType.LIST, 'syncLogs');
        }
      } finally {
        setLoadingData(false);
      }
    },
    [flushBufferedClicks, syncPublicLinksToServer]
  );

  useEffect(() => {
    if (!authReady || !user) return;
    void loadWorkspaceData(user);
  }, [authReady, user, loadWorkspaceData]);

  const handleSaveLink = async (payload: LinkFormPayload) => {
    if (!user) return;
    const uid = user.uid;

    if (editingLink) {
      const linkRef = doc(db, 'links', editingLink.id);
      const oldSlugLower = editingLink.slug.toLowerCase();
      const newSlugLower = payload.slug.toLowerCase();
      const batch = writeBatch(db);
      batch.update(linkRef, {
        ...payload,
        syncedToGitlab: false,
        updatedAt: serverTimestamp(),
      });
      if (oldSlugLower !== newSlugLower) {
        batch.delete(doc(db, 'publicRedirects', oldSlugLower));
      }
      batch.set(doc(db, 'publicRedirects', newSlugLower), {
        slug: newSlugLower,
        prefix: normalizePrefix(payload.prefix),
        destinationUrl: payload.destinationUrl,
        redirectCode: payload.redirectCode,
        status: payload.status,
        utmSource: payload.utmSource,
        utmMedium: payload.utmMedium,
        utmCampaign: payload.utmCampaign,
        utmContent: payload.utmContent,
        updatedAt: serverTimestamp(),
      });

      try {
        await batch.commit();
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, `links/${editingLink.id}`);
      }
      const updatedList = links.map((l) =>
        l.id === editingLink.id ? { ...l, ...payload, syncedToGitlab: false } : l
      );
      setLinks(updatedList);
      await syncPublicLinksToServer(uid, updatedList);
      setBannerMessage(`Tautan /${payload.slug} berhasil diperbarui.`);
    } else {
      const newId = generateReverseTimeId('lnk');
      const linkRef = doc(db, 'links', newId);
      const slugLower = payload.slug.toLowerCase();
      const newDocData = {
        ownerId: uid,
        ...payload,
        clickCount: 0,
        syncedToGitlab: false,
      };
      const batch = writeBatch(db);
      batch.set(linkRef, {
        ...newDocData,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      batch.set(doc(db, 'publicRedirects', slugLower), {
        slug: slugLower,
        prefix: normalizePrefix(payload.prefix),
        destinationUrl: payload.destinationUrl,
        redirectCode: payload.redirectCode,
        status: payload.status,
        utmSource: payload.utmSource,
        utmMedium: payload.utmMedium,
        utmCampaign: payload.utmCampaign,
        utmContent: payload.utmContent,
        updatedAt: serverTimestamp(),
      });

      try {
        await batch.commit();
      } catch (err) {
        handleFirestoreError(err, OperationType.CREATE, `links/${newId}`);
      }
      const createdLink: ShortLink = {
        id: newId,
        ...newDocData,
      };
      const updatedList = [createdLink, ...links];
      setLinks(updatedList);
      await syncPublicLinksToServer(uid, updatedList);
      setBannerMessage(
        `Short link ${buildShortUrl(payload.domain, payload.prefix, payload.slug)} siap digunakan.`
      );
    }
    setTimeout(() => setBannerMessage(null), 4000);
  };

  const handleSaveLinksBatch = async (payloads: LinkFormPayload[]): Promise<ShortLink[]> => {
    if (!user || payloads.length === 0) return [];
    const uid = user.uid;
    const baseStamp = String(9999999999999 - Date.now()).padStart(13, '0');
    const createdLinks: ShortLink[] = [];

    const CHUNK_SIZE = 50;
    for (let offset = 0; offset < payloads.length; offset += CHUNK_SIZE) {
      const slice = payloads.slice(offset, offset + CHUNK_SIZE);
      const batch = writeBatch(db);

      slice.forEach((payload, idx) => {
        const globalIdx = offset + idx;
        const rand = Math.random().toString(36).slice(2, 7);
        const newId = `lnk_${baseStamp}_${rand}_${globalIdx}`;
        const slugLower = payload.slug.toLowerCase();
        const cleanPrefix = normalizePrefix(payload.prefix);
        const newDocData = {
          ownerId: uid,
          ...payload,
          prefix: cleanPrefix,
          clickCount: 0,
          syncedToGitlab: false,
        };

        batch.set(doc(db, 'links', newId), {
          ...newDocData,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        batch.set(doc(db, 'publicRedirects', slugLower), {
          slug: slugLower,
          prefix: cleanPrefix,
          destinationUrl: payload.destinationUrl,
          redirectCode: payload.redirectCode,
          status: payload.status,
          utmSource: payload.utmSource,
          utmMedium: payload.utmMedium,
          utmCampaign: payload.utmCampaign,
          utmContent: payload.utmContent,
          updatedAt: serverTimestamp(),
        });

        createdLinks.push({
          id: newId,
          ...newDocData,
        });
      });

      try {
        await batch.commit();
      } catch (err) {
        handleFirestoreError(err, OperationType.CREATE, 'links');
      }
    }

    const updatedList = [...createdLinks, ...links];
    setLinks(updatedList);
    await syncPublicLinksToServer(uid, updatedList);
    setBannerMessage(`${createdLinks.length} short link berhasil dibuat secara bersamaan.`);
    setTimeout(() => setBannerMessage(null), 4500);
    return createdLinks;
  };

  const handleCreateNewSlugForLink = async (source: ShortLink, forceMp4?: boolean) => {
    if (!user || duplicatingId) return;
    setDuplicatingId(source.id);
    try {
      const uid = user.uid;
      const newId = generateReverseTimeId('lnk');
      const preserveMp4 =
        typeof forceMp4 === 'boolean'
          ? forceMp4
          : source.slug.toLowerCase().endsWith('.mp4');
      const newSlug = generateUniqueSlug(
        links.map((l) => l.slug),
        preserveMp4
      );
      const slugLower = newSlug.toLowerCase();
      const cleanPrefix = normalizePrefix(source.prefix || '');
      const newDocData = {
        ownerId: uid,
        slug: newSlug,
        prefix: cleanPrefix,
        domain: source.domain,
        destinationUrl: source.destinationUrl,
        title: (source.title || 'Tautan').slice(0, SCHEMA_LIMITS.titleMaxLength),
        category: (source.category || 'Umum').slice(0, SCHEMA_LIMITS.categoryMaxLength),
        status: 'active' as const,
        redirectCode: source.redirectCode === 301 ? (301 as const) : (302 as const),
        utmSource: source.utmSource || '',
        utmMedium: source.utmMedium || '',
        utmCampaign: source.utmCampaign || '',
        utmContent: source.utmContent || '',
        clickCount: 0,
        syncedToGitlab: false,
      };

      const batch = writeBatch(db);
      batch.set(doc(db, 'links', newId), {
        ...newDocData,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      batch.set(doc(db, 'publicRedirects', slugLower), {
        slug: slugLower,
        prefix: cleanPrefix,
        destinationUrl: newDocData.destinationUrl,
        redirectCode: newDocData.redirectCode,
        status: 'active',
        utmSource: newDocData.utmSource,
        utmMedium: newDocData.utmMedium,
        utmCampaign: newDocData.utmCampaign,
        utmContent: newDocData.utmContent,
        updatedAt: serverTimestamp(),
      });

      try {
        await batch.commit();
      } catch (err) {
        handleFirestoreError(err, OperationType.CREATE, `links/${newId}`);
      }

      const createdLink: ShortLink = {
        id: newId,
        ...newDocData,
      };
      const updatedList = [createdLink, ...links];
      setLinks(updatedList);
      await syncPublicLinksToServer(uid, updatedList);

      const newShortUrl = buildShortUrl(createdLink.domain, createdLink.prefix, createdLink.slug);
      try {
        await navigator.clipboard.writeText(newShortUrl);
        setCopiedId(newId);
        setTimeout(() => setCopiedId(null), 2200);
      } catch {
        // Clipboard permission optional
      }

      setBannerMessage(`Slug baru ${newShortUrl} berhasil dibuat dan disalin.`);
      setTimeout(() => setBannerMessage(null), 4500);
    } finally {
      setDuplicatingId(null);
    }
  };

  const handleToggleStatus = async (link: ShortLink) => {
    if (!user) return;
    const nextStatus: ShortLink['status'] = link.status === 'active' ? 'paused' : 'active';
    const linkRef = doc(db, 'links', link.id);
    const slugLower = link.slug.toLowerCase();
    const batch = writeBatch(db);
    batch.update(linkRef, {
      status: nextStatus,
      syncedToGitlab: false,
      updatedAt: serverTimestamp(),
    });
    batch.set(doc(db, 'publicRedirects', slugLower), {
      slug: slugLower,
      prefix: normalizePrefix(link.prefix),
      destinationUrl: link.destinationUrl,
      redirectCode: link.redirectCode,
      status: nextStatus,
      utmSource: link.utmSource || '',
      utmMedium: link.utmMedium || '',
      utmCampaign: link.utmCampaign || '',
      utmContent: link.utmContent || '',
      updatedAt: serverTimestamp(),
    });
    try {
      await batch.commit();
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `links/${link.id}`);
    }
    const updatedList: ShortLink[] = links.map((l) =>
      l.id === link.id ? { ...l, status: nextStatus, syncedToGitlab: false } : l
    );
    setLinks(updatedList);
    await syncPublicLinksToServer(user.uid, updatedList);
  };

  const handleDeleteLink = async (link: ShortLink) => {
    if (!user) return;
    const linkRef = doc(db, 'links', link.id);
    const batch = writeBatch(db);
    batch.delete(linkRef);
    batch.delete(doc(db, 'publicRedirects', link.slug.toLowerCase()));
    try {
      await batch.commit();
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `links/${link.id}`);
    }
    const updatedList = links.filter((l) => l.id !== link.id);
    setLinks(updatedList);
    setConfirmDeleteId(null);
    await syncPublicLinksToServer(user.uid, updatedList);
  };

  const handleRecordTestClick = async (link: ShortLink) => {
    if (!user) return;
    const uid = user.uid;
    const clickId = generateReverseTimeId('clk');
    const nowIso = new Date().toISOString();
    const { device, browser, os } = detectClientDeviceInfo();
    const sampleReferrers = ['Instagram', 'WhatsApp', 'Google Search', 'Direct', 'ceritakehidupan.web.id'];
    const pickedRef = sampleReferrers[Math.floor(Math.random() * sampleReferrers.length)];

    const batch = writeBatch(db);
    const clickRef = doc(db, 'clickEvents', clickId);
    const linkRef = doc(db, 'links', link.id);

    const eventData = {
      linkId: link.id,
      ownerId: uid,
      slug: link.slug,
      referrer: pickedRef,
      device,
      browser,
      os,
      country: 'Indonesia',
      sourceType: 'test' as const,
      occurredAtIso: nowIso,
    };

    batch.set(clickRef, {
      ...eventData,
      createdAt: serverTimestamp(),
    });
    batch.update(linkRef, {
      clickCount: increment(1),
      lastClickedAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    try {
      await batch.commit();
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `clickEvents/${clickId}`);
    }

    setLinks((prev) =>
      prev.map((l) => (l.id === link.id ? { ...l, clickCount: l.clickCount + 1 } : l))
    );
    setClickEvents((prev) => [{ id: clickId, ...eventData }, ...prev]);
  };

  const handleRefreshClicks = async () => {
    if (!user) return;
    await loadWorkspaceData(user);
  };

  const handleSaveProfileConfig = async (updates: Partial<UserProfile>) => {
    if (!user || !profile) return;
    const uid = user.uid;
    const merged: UserProfile = { ...profile, ...updates };
    const userRef = doc(db, 'users', uid);
    try {
      await updateDoc(userRef, {
        displayName: merged.displayName,
        email: merged.email,
        domain: merged.domain,
        defaultPrefix: merged.defaultPrefix,
        gitlabHost: merged.gitlabHost,
        gitlabProjectId: merged.gitlabProjectId,
        gitlabBranch: merged.gitlabBranch,
        redirectsFilePath: merged.redirectsFilePath,
        workerFilePath: merged.workerFilePath,
        cloudflareMode: merged.cloudflareMode,
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `users/${uid}`);
    }
    setProfile(merged);
  };

  const handleRecordSyncLog = async (payload: {
    provider: 'gitlab-api' | 'cloudflare-export';
    branch: string;
    commitSha: string;
    commitMessage: string;
    linkCount: number;
    status: 'success' | 'exported';
    targetFiles: string;
  }) => {
    if (!user) return;
    const uid = user.uid;
    const logId = generateReverseTimeId('syn');
    const logRef = doc(db, 'syncLogs', logId);
    const batch = writeBatch(db);

    batch.set(logRef, {
      ownerId: uid,
      ...payload,
      createdAt: serverTimestamp(),
    });

    if (payload.provider === 'gitlab-api') {
      for (const link of links) {
        if (!link.syncedToGitlab) {
          batch.update(doc(db, 'links', link.id), {
            syncedToGitlab: true,
            updatedAt: serverTimestamp(),
          });
        }
      }
    }

    try {
      await batch.commit();
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `syncLogs/${logId}`);
    }

    if (payload.provider === 'gitlab-api') {
      setLinks((prev) => prev.map((l) => ({ ...l, syncedToGitlab: true })));
    }
    setSyncLogs((prev) => [{ id: logId, ownerId: uid, ...payload }, ...prev]);
  };

  const handleCreateSampleLinks = async () => {
    if (!user || !profile) return;
    setSeedingSample(true);
    try {
      const uid = user.uid;
      const samples: LinkFormPayload[] = [
        {
          title: 'Artikel Unggulan Refleksi Hidup',
          slug: 'refleksi-hidup',
          prefix: profile.defaultPrefix,
          domain: profile.domain,
          destinationUrl: `https://${profile.domain}/artikel/refleksi-makna-kehidupan`,
          category: 'Artikel',
          status: 'active',
          redirectCode: 302,
          utmSource: 'instagram',
          utmMedium: 'bio',
          utmCampaign: 'pembaca_2026',
          utmContent: 'profil',
        },
        {
          title: 'Newsletter Mingguan CeritaKehidupan',
          slug: 'newsletter',
          prefix: profile.defaultPrefix,
          domain: profile.domain,
          destinationUrl: `https://${profile.domain}/langganan-newsletter`,
          category: 'Kampanye',
          status: 'active',
          redirectCode: 302,
          utmSource: 'whatsapp',
          utmMedium: 'broadcast',
          utmCampaign: 'edisi_mingguan',
          utmContent: 'cta_utama',
        },
        {
          title: 'Kumpulan E-Book & Panduan Menulis',
          slug: 'panduan-menulis',
          prefix: profile.defaultPrefix,
          domain: profile.domain,
          destinationUrl: `https://${profile.domain}/koleksi-panduan`,
          category: 'Produk',
          status: 'active',
          redirectCode: 301,
          utmSource: 'google',
          utmMedium: 'organic',
          utmCampaign: 'panduan_menulis',
          utmContent: '',
        },
      ];

      const batch = writeBatch(db);
      const created: ShortLink[] = [];
      for (const item of samples) {
        const id = generateReverseTimeId('lnk');
        const slugLower = item.slug.toLowerCase();
        batch.set(doc(db, 'links', id), {
          ownerId: uid,
          ...item,
          clickCount: 0,
          syncedToGitlab: false,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        batch.set(doc(db, 'publicRedirects', slugLower), {
          slug: slugLower,
          prefix: normalizePrefix(item.prefix),
          destinationUrl: item.destinationUrl,
          redirectCode: item.redirectCode,
          status: item.status,
          utmSource: item.utmSource,
          utmMedium: item.utmMedium,
          utmCampaign: item.utmCampaign,
          utmContent: item.utmContent,
          updatedAt: serverTimestamp(),
        });
        created.push({ id, ownerId: uid, ...item, clickCount: 0, syncedToGitlab: false });
      }
      await batch.commit();

      const updated = [...created, ...links];
      setLinks(updated);
      await syncPublicLinksToServer(uid, updated);
      setBannerMessage('3 contoh short link untuk ceritakehidupan.web.id berhasil ditambahkan.');
      setTimeout(() => setBannerMessage(null), 4000);
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, 'links');
    } finally {
      setSeedingSample(false);
    }
  };

  const handleCopyShortUrl = async (link: ShortLink) => {
    const url = buildShortUrl(link.domain, link.prefix, link.slug);
    await navigator.clipboard.writeText(url);
    setCopiedId(link.id);
    setTimeout(() => setCopiedId(null), 1800);
  };

  const handleCopyGroupUrls = async (groupKey: string, groupLinks: ShortLink[]) => {
    const activeItems = groupLinks.filter((l) => l.status === 'active');
    const sourceItems = activeItems.length > 0 ? activeItems : groupLinks;
    const text = sourceItems
      .map((l) => buildShortUrl(l.domain, l.prefix, l.slug))
      .join('\n');
    await navigator.clipboard.writeText(text);
    setCopiedGroupKey(groupKey);
    setTimeout(() => setCopiedGroupKey(null), 2000);
    setBannerMessage(`${sourceItems.length} short URL dalam grup disalin ke clipboard.`);
    setTimeout(() => setBannerMessage(null), 3500);
  };

  const toggleGroupCollapse = (groupKey: string) => {
    setCollapsedGroups((prev) => ({ ...prev, [groupKey]: !prev[groupKey] }));
  };

  const filteredLinks = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return links.filter((link) => {
      if (statusFilter !== 'all' && link.status !== statusFilter) return false;
      if (!q) return true;
      return (
        link.title.toLowerCase().includes(q) ||
        link.slug.toLowerCase().includes(q) ||
        link.destinationUrl.toLowerCase().includes(q) ||
        link.category.toLowerCase().includes(q)
      );
    });
  }, [links, searchQuery, statusFilter]);

  const groupedLinks = useMemo(() => {
    const map = new Map<
      string,
      {
        key: string;
        destinationUrl: string;
        title: string;
        category: string;
        primaryLink: ShortLink;
        items: ShortLink[];
        totalClicks: number;
        activeCount: number;
        hasOwnHomeWarning: boolean;
      }
    >();

    for (const link of filteredLinks) {
      const normalizedDest = link.destinationUrl.trim().replace(/\/+$/, '').toLowerCase();
      const key = normalizedDest || link.id;
      const existing = map.get(key);
      if (!existing) {
        map.set(key, {
          key,
          destinationUrl: link.destinationUrl,
          title: link.title,
          category: link.category || 'Umum',
          primaryLink: link,
          items: [link],
          totalClicks: link.clickCount,
          activeCount: link.status === 'active' ? 1 : 0,
          hasOwnHomeWarning: normalizedDest === `https://${link.domain}`.toLowerCase(),
        });
      } else {
        existing.items.push(link);
        existing.totalClicks += link.clickCount;
        if (link.status === 'active') existing.activeCount += 1;
      }
    }

    return Array.from(map.values());
  }, [filteredLinks]);

  const totalClicks = useMemo(
    () => links.reduce((sum, l) => sum + l.clickCount, 0),
    [links]
  );
  const activeCount = useMemo(
    () => links.filter((l) => l.status === 'active').length,
    [links]
  );
  const unsyncedCount = useMemo(
    () => links.filter((l) => !l.syncedToGitlab).length,
    [links]
  );

  if (!authReady) {
    return (
      <div className="min-h-screen bg-[#F8FAFC] flex items-center justify-center">
        <div className="text-sm text-slate-500">Memuat ruang kerja...</div>
      </div>
    );
  }

  if (!user) {
    return (
      <AuthGate
        onSignIn={async () => {
          setAuthError(null);
          const signedUser = await signInWithGoogle();
          const email = (signedUser.email || '').toLowerCase();
          if (!signedUser.emailVerified || email !== ALLOWED_OWNER_EMAIL) {
            await signOutUser();
            const deniedMsg =
              'Akses ditolak. Akun Anda tidak memiliki izin untuk masuk ke ruang kerja ini.';
            setAuthError(deniedMsg);
            throw new Error(deniedMsg);
          }
        }}
        notFoundSlug={notFoundSlug}
        externalError={authError}
      />
    );
  }

  const tabTitles: Record<WorkspaceTab, string> = {
    links: 'Tautan Singkat',
    analytics: 'Analitik Klik',
    gitlab: 'GitLab & Cloudflare',
    settings: 'Pengaturan',
  };

  return (
    <div className="min-h-screen bg-[#F8FAFC] text-slate-900 flex">
      {/* Mobile sidebar backdrop */}
      {mobileNavOpen && (
        <div
          className="fixed inset-0 z-40 bg-slate-900/40 lg:hidden"
          onClick={() => setMobileNavOpen(false)}
        />
      )}

      {/* Sidebar */}
      <aside
        className={`fixed lg:sticky top-0 left-0 z-50 h-screen w-64 bg-white border-r border-slate-200 flex flex-col justify-between transition-transform duration-150 lg:translate-x-0 ${
          mobileNavOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        <div>
          <div className="h-16 px-6 flex items-center justify-between border-b border-slate-200">
            <div className="min-w-0">
              <span className="font-display text-lg font-bold tracking-tight text-slate-900 block">
                CeritaLink
              </span>
              <span className="font-mono text-[11px] text-slate-500 block truncate">
                {profile?.domain || 'ceritakehidupan.web.id'}
              </span>
            </div>
            <button
              type="button"
              onClick={() => setMobileNavOpen(false)}
              aria-label="Tutup menu"
              className="lg:hidden p-1.5 text-slate-500 hover:text-slate-900 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <nav className="p-3 space-y-1">
            <button
              type="button"
              onClick={() => {
                setActiveTab('links');
                setMobileNavOpen(false);
              }}
              className={`w-full flex items-center gap-3 px-3.5 py-2.5 text-sm font-medium rounded-lg transition-colors whitespace-nowrap cursor-pointer ${
                activeTab === 'links'
                  ? 'bg-blue-50 text-blue-700'
                  : 'text-slate-600 hover:text-slate-900 hover:bg-slate-50'
              }`}
            >
              <Link2 className="w-4 h-4 shrink-0" />
              <span>Tautan Singkat</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setActiveTab('analytics');
                setMobileNavOpen(false);
              }}
              className={`w-full flex items-center gap-3 px-3.5 py-2.5 text-sm font-medium rounded-lg transition-colors whitespace-nowrap cursor-pointer ${
                activeTab === 'analytics'
                  ? 'bg-blue-50 text-blue-700'
                  : 'text-slate-600 hover:text-slate-900 hover:bg-slate-50'
              }`}
            >
              <BarChart3 className="w-4 h-4 shrink-0" />
              <span>Analitik Klik</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setActiveTab('gitlab');
                setMobileNavOpen(false);
              }}
              className={`w-full flex items-center gap-3 px-3.5 py-2.5 text-sm font-medium rounded-lg transition-colors whitespace-nowrap cursor-pointer ${
                activeTab === 'gitlab'
                  ? 'bg-blue-50 text-blue-700'
                  : 'text-slate-600 hover:text-slate-900 hover:bg-slate-50'
              }`}
            >
              <GitBranch className="w-4 h-4 shrink-0" />
              <span>GitLab &amp; Cloudflare</span>
            </button>
          </nav>
        </div>

        <div className="p-4 border-t border-slate-200 space-y-3">
          <div className="min-w-0">
            <p className="text-xs font-semibold text-slate-900 truncate">
              {profile?.displayName || user.displayName || 'Pemilik Situs'}
            </p>
            <p className="text-[11px] text-slate-500 truncate">{user.email}</p>
          </div>
          <button
            type="button"
            onClick={() => void signOutUser()}
            className="w-full inline-flex items-center justify-center gap-2 px-3 py-2 text-xs font-medium text-slate-700 bg-slate-100 rounded-lg hover:bg-slate-200 transition-colors cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>Keluar</span>
          </button>
        </div>
      </aside>

      {/* Main Content */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Top Bar Contract: Breadcrumb on left, 1 primary action on right */}
        <header className="sticky top-0 z-30 h-16 bg-white border-b border-slate-200 px-4 sm:px-8 flex items-center justify-between gap-8">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileNavOpen(true)}
              aria-label="Buka navigasi"
              className="lg:hidden p-2 text-slate-600 hover:text-slate-900 rounded-lg hover:bg-slate-100 cursor-pointer"
            >
              <Menu className="w-4 h-4" />
            </button>
            <div className="flex items-center gap-2 text-sm min-w-0">
              <span className="font-mono text-xs text-slate-500 hidden sm:inline truncate">
                {profile?.domain || 'ceritakehidupan.web.id'}
              </span>
              <span className="text-slate-300 hidden sm:inline">/</span>
              <h1 className="font-display text-sm sm:text-base font-semibold text-slate-900 truncate">
                {tabTitles[activeTab]}
              </h1>
            </div>
          </div>

          <button
            type="button"
            onClick={() => {
              setEditingLink(null);
              setFormModalOpen(true);
            }}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs sm:text-sm font-semibold text-white bg-blue-700 rounded-lg hover:bg-blue-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            <span>Buat Short Link</span>
          </button>
        </header>

        <main className="flex-1 p-4 sm:p-8 max-w-7xl w-full mx-auto space-y-6">
          {bannerMessage && (
            <div className="p-3.5 bg-emerald-50 border border-emerald-200 rounded-xl text-sm text-emerald-900 flex items-center justify-between gap-4">
              <span>{bannerMessage}</span>
              <button
                type="button"
                onClick={() => setBannerMessage(null)}
                className="text-emerald-700 hover:text-emerald-900 text-xs font-medium cursor-pointer"
              >
                Tutup
              </button>
            </div>
          )}

          {activeTab === 'links' && (
            <>
              {/* 4-column KPI Strip */}
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
                <div className="bg-white border border-slate-200 rounded-xl p-5">
                  <p className="text-xs font-medium text-slate-500">Total Short Link</p>
                  <p className="font-mono tabular-nums text-2xl font-bold text-slate-900 mt-1.5">
                    {links.length}
                  </p>
                  <p className="text-xs text-slate-500 mt-1">
                    Domain {profile?.domain || 'ceritakehidupan.web.id'}
                  </p>
                </div>

                <div className="bg-white border border-slate-200 rounded-xl p-5">
                  <p className="text-xs font-medium text-slate-500">Tautan Aktif</p>
                  <p className="font-mono tabular-nums text-2xl font-bold text-emerald-700 mt-1.5">
                    {activeCount}
                  </p>
                  <p className="text-xs text-slate-500 mt-1">
                    {links.length - activeCount} dijeda sementara
                  </p>
                </div>

                <div className="bg-white border border-slate-200 rounded-xl p-5">
                  <p className="text-xs font-medium text-slate-500">Total Klik Tercatat</p>
                  <p className="font-mono tabular-nums text-2xl font-bold text-blue-700 mt-1.5">
                    {totalClicks.toLocaleString('id-ID')}
                  </p>
                  <p className="text-xs text-slate-500 mt-1">Akumulasi seluruh tautan</p>
                </div>

                <div className="bg-white border border-slate-200 rounded-xl p-5">
                  <p className="text-xs font-medium text-slate-500">Menunggu Sync GitLab</p>
                  <p className="font-mono tabular-nums text-2xl font-bold text-slate-900 mt-1.5">
                    {unsyncedCount}
                  </p>
                  <button
                    type="button"
                    onClick={() => setActiveTab('gitlab')}
                    className="text-xs font-medium text-blue-700 hover:underline mt-1 cursor-pointer"
                  >
                    Buka panel GitLab →
                  </button>
                </div>
              </div>

              {/* Filter Toolbar */}
              <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-wrap items-center justify-between gap-4">
                <div className="relative flex-1 min-w-[220px] max-w-md">
                  <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Cari judul, slug, atau URL tujuan..."
                    className="w-full pl-10 pr-4 py-2 text-sm bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600 focus:bg-white"
                  />
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
                    {(
                      [
                        { key: 'all', label: 'Semua' },
                        { key: 'active', label: 'Aktif' },
                        { key: 'paused', label: 'Dijeda' },
                      ] as const
                    ).map((item) => (
                      <button
                        key={item.key}
                        type="button"
                        onClick={() => setStatusFilter(item.key)}
                        className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                          statusFilter === item.key
                            ? 'bg-white text-slate-900 shadow-sm'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        {item.label}
                      </button>
                    ))}
                  </div>

                  <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
                    <button
                      type="button"
                      onClick={() => setViewMode('grouped')}
                      className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                        viewMode === 'grouped'
                          ? 'bg-white text-slate-900 shadow-sm'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      Per Grup URL
                    </button>
                    <button
                      type="button"
                      onClick={() => setViewMode('table')}
                      className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                        viewMode === 'table'
                          ? 'bg-white text-slate-900 shadow-sm'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      Daftar Baris
                    </button>
                  </div>
                </div>
              </div>

              {/* Links List (Grouped by Destination URL or Flat Table) */}
              {loadingData ? (
                <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-3">
                  {[1, 2, 3].map((row) => (
                    <div key={row} className="h-12 bg-slate-100 rounded-lg animate-pulse" />
                  ))}
                </div>
              ) : filteredLinks.length === 0 ? (
                <div className="bg-white border border-slate-200 rounded-xl p-12 text-center">
                  <p className="font-display text-base font-semibold text-slate-900 mb-1.5">
                    {links.length === 0
                      ? 'Belum ada short link untuk ceritakehidupan.web.id'
                      : 'Tidak ada tautan yang sesuai dengan filter'}
                  </p>
                  <p className="text-sm text-slate-500 max-w-md mx-auto mb-6">
                    {links.length === 0
                      ? 'Mulai dengan membuat short link baru atau tambahkan 3 contoh tautan untuk mencoba analitik klik dan ekspor GitLab Cloudflare.'
                      : 'Ubah kata kunci pencarian atau filter status untuk melihat tautan lainnya.'}
                  </p>
                  {links.length === 0 && (
                    <div className="flex flex-wrap items-center justify-center gap-3">
                      <button
                        type="button"
                        onClick={() => {
                          setEditingLink(null);
                          setFormModalOpen(true);
                        }}
                        className="px-4 py-2.5 text-sm font-semibold text-white bg-blue-700 rounded-lg hover:bg-blue-800 transition-colors cursor-pointer"
                      >
                        Buat Short Link Pertama
                      </button>
                      <button
                        type="button"
                        onClick={handleCreateSampleLinks}
                        disabled={seedingSample}
                        className="px-4 py-2.5 text-sm font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 transition-colors cursor-pointer disabled:opacity-60"
                      >
                        {seedingSample ? 'Menyiapkan...' : 'Muat 3 Contoh Tautan'}
                      </button>
                    </div>
                  )}
                </div>
              ) : viewMode === 'grouped' ? (
                <div className="space-y-4">
                  {groupedLinks.map((group) => {
                    const isCollapsed = Boolean(collapsedGroups[group.key]);
                    const isDuplicating = duplicatingId === group.primaryLink.id;
                    return (
                      <section
                        key={group.key}
                        className="bg-white border border-slate-200 rounded-xl overflow-hidden"
                      >
                        <div className="px-5 py-3.5 bg-slate-50/70 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
                          <div className="flex items-start gap-2.5 min-w-0 flex-1">
                            <button
                              type="button"
                              onClick={() => toggleGroupCollapse(group.key)}
                              aria-label={isCollapsed ? 'Tampilkan daftar slug' : 'Sembunyikan daftar slug'}
                              className="mt-0.5 p-1 text-slate-500 hover:text-slate-900 rounded hover:bg-slate-200/70 transition-colors cursor-pointer shrink-0"
                            >
                              {isCollapsed ? (
                                <ChevronRight className="w-4 h-4" />
                              ) : (
                                <ChevronDown className="w-4 h-4" />
                              )}
                            </button>
                            <div className="min-w-0 flex-1">
                              <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                                <button
                                  type="button"
                                  onClick={() => toggleGroupCollapse(group.key)}
                                  className="font-display text-sm font-bold text-slate-900 hover:text-blue-700 text-left truncate max-w-md cursor-pointer"
                                >
                                  {group.title}
                                </button>
                                <span className="font-mono tabular-nums text-xs text-slate-500">
                                  ({group.items.length} slug · {group.totalClicks.toLocaleString('id-ID')} klik)
                                </span>
                              </div>
                              <p
                                className="font-mono text-xs text-slate-600 truncate max-w-2xl mt-0.5"
                                title={group.destinationUrl}
                              >
                                {group.destinationUrl}
                              </p>
                              {group.hasOwnHomeWarning && (
                                <p className="text-[11px] font-medium text-amber-700 mt-0.5">
                                  Tujuan masih ke beranda sendiri — klik Edit pada slug untuk mengganti URL tujuan.
                                </p>
                              )}
                            </div>
                          </div>

                          <div className="flex flex-wrap items-center gap-2 shrink-0">
                            <button
                              type="button"
                              onClick={() => void handleCreateNewSlugForLink(group.primaryLink, false)}
                              disabled={isDuplicating}
                              title="Buat slug acak baru untuk URL ini dan langsung salin"
                              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-blue-700 rounded-lg hover:bg-blue-800 transition-colors cursor-pointer disabled:opacity-50 whitespace-nowrap"
                            >
                              <CopyPlus className="w-3.5 h-3.5" />
                              <span>+ Slug Baru</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => void handleCreateNewSlugForLink(group.primaryLink, true)}
                              disabled={isDuplicating}
                              title="Buat slug berakhiran .mp4 baru untuk URL ini dan langsung salin"
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 font-mono text-xs font-medium text-blue-700 bg-blue-50 border border-blue-200 rounded-lg hover:bg-blue-100 transition-colors cursor-pointer disabled:opacity-50 whitespace-nowrap"
                            >
                              <span>+ .mp4</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => void handleCopyGroupUrls(group.key, group.items)}
                              title="Salin semua short URL aktif di grup ini sekaligus"
                              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-100 transition-colors cursor-pointer whitespace-nowrap"
                            >
                              {copiedGroupKey === group.key ? (
                                <Check className="w-3.5 h-3.5 text-emerald-600" />
                              ) : (
                                <Copy className="w-3.5 h-3.5" />
                              )}
                              <span>
                                {copiedGroupKey === group.key ? 'Semua Disalin' : 'Salin Semua'}
                              </span>
                            </button>
                          </div>
                        </div>

                        {!isCollapsed && (
                          <div className="p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                            {group.items.map((link) => {
                              const shortUrl = buildShortUrl(link.domain, link.prefix, link.slug);
                              const isDeleting = confirmDeleteId === link.id;
                              const isCopied = copiedId === link.id;
                              return (
                                <div
                                  key={link.id}
                                  className={`border rounded-lg px-3.5 py-2.5 transition-colors flex flex-col justify-between gap-2 ${
                                    isCopied
                                      ? 'border-emerald-300 bg-emerald-50/40'
                                      : 'border-slate-200 bg-white hover:border-blue-300'
                                  }`}
                                >
                                  <div className="flex items-start justify-between gap-2">
                                    <button
                                      type="button"
                                      onClick={() => void handleCopyShortUrl(link)}
                                      title={`Klik untuk menyalin ${shortUrl}`}
                                      className="min-w-0 text-left group cursor-pointer flex-1"
                                    >
                                      <div className="flex items-center gap-1.5">
                                        <span className="font-mono text-xs font-semibold text-blue-700 group-hover:underline truncate">
                                          {formatShortPath(link.prefix, link.slug)}
                                        </span>
                                        {isCopied ? (
                                          <Check className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                                        ) : (
                                          <Copy className="w-3 h-3 text-slate-400 group-hover:text-blue-700 shrink-0" />
                                        )}
                                      </div>
                                      <p className="font-mono text-[11px] text-slate-400 truncate mt-0.5">
                                        {isCopied ? 'Tersalin ke clipboard!' : shortUrl}
                                      </p>
                                    </button>

                                    <div className="flex items-center gap-2 shrink-0">
                                      <span
                                        className={`text-[11px] font-medium ${
                                          link.status === 'active'
                                            ? 'text-emerald-700'
                                            : 'text-amber-700'
                                        }`}
                                      >
                                        {link.status === 'active' ? 'Aktif' : 'Dijeda'}
                                      </span>
                                      <button
                                        type="button"
                                        onClick={() => {
                                          setSelectedAnalyticsLinkId(link.id);
                                          setActiveTab('analytics');
                                        }}
                                        className="font-mono tabular-nums text-xs font-bold text-slate-700 hover:text-blue-700 cursor-pointer"
                                        title="Lihat analitik klik slug ini"
                                      >
                                        {link.clickCount.toLocaleString('id-ID')}
                                      </button>
                                    </div>
                                  </div>

                                  <div className="flex items-center justify-between gap-2 pt-1.5 border-t border-slate-100">
                                    <span className="font-mono text-[11px] text-slate-400">
                                      HTTP {link.redirectCode}
                                    </span>

                                    {isDeleting ? (
                                      <div className="inline-flex items-center gap-1.5">
                                        <button
                                          type="button"
                                          onClick={() => void handleDeleteLink(link)}
                                          className="px-2 py-0.5 text-[11px] font-semibold text-white bg-red-600 rounded hover:bg-red-700 cursor-pointer"
                                        >
                                          Hapus
                                        </button>
                                        <button
                                          type="button"
                                          onClick={() => setConfirmDeleteId(null)}
                                          className="px-2 py-0.5 text-[11px] font-medium text-slate-600 bg-slate-100 rounded hover:bg-slate-200 cursor-pointer"
                                        >
                                          Batal
                                        </button>
                                      </div>
                                    ) : (
                                      <div className="inline-flex items-center gap-0.5">
                                        <a
                                          href={formatShortPath(link.prefix, encodeURIComponent(link.slug))}
                                          target="_blank"
                                          rel="noopener noreferrer"
                                          title="Uji redirect tautan ini"
                                          aria-label="Uji redirect tautan ini"
                                          className="p-1.5 text-slate-400 hover:text-blue-700 rounded hover:bg-slate-100 transition-colors"
                                        >
                                          <ExternalLink className="w-3.5 h-3.5" />
                                        </a>
                                        <button
                                          type="button"
                                          onClick={() => setQrLink(link)}
                                          title="QR Code"
                                          aria-label="QR Code"
                                          className="p-1.5 text-slate-400 hover:text-slate-900 rounded hover:bg-slate-100 transition-colors cursor-pointer"
                                        >
                                          <QrCode className="w-3.5 h-3.5" />
                                        </button>
                                        <button
                                          type="button"
                                          onClick={() => {
                                            setEditingLink(link);
                                            setFormModalOpen(true);
                                          }}
                                          title="Edit"
                                          aria-label="Edit"
                                          className="p-1.5 text-slate-400 hover:text-slate-900 rounded hover:bg-slate-100 transition-colors cursor-pointer"
                                        >
                                          <Pencil className="w-3.5 h-3.5" />
                                        </button>
                                        <button
                                          type="button"
                                          onClick={() => void handleToggleStatus(link)}
                                          title={link.status === 'active' ? 'Jeda sementara' : 'Aktifkan kembali'}
                                          aria-label={link.status === 'active' ? 'Jeda sementara' : 'Aktifkan kembali'}
                                          className="p-1.5 text-slate-400 hover:text-slate-900 rounded hover:bg-slate-100 transition-colors cursor-pointer"
                                        >
                                          {link.status === 'active' ? (
                                            <Pause className="w-3.5 h-3.5" />
                                          ) : (
                                            <Play className="w-3.5 h-3.5" />
                                          )}
                                        </button>
                                        <button
                                          type="button"
                                          onClick={() => setConfirmDeleteId(link.id)}
                                          title="Hapus"
                                          aria-label="Hapus"
                                          className="p-1.5 text-slate-400 hover:text-red-600 rounded hover:bg-red-50 transition-colors cursor-pointer"
                                        >
                                          <Trash2 className="w-3.5 h-3.5" />
                                        </button>
                                      </div>
                                    )}
                                  </div>
                                </div>
                              );
                            })}
                          </div>
                        )}
                      </section>
                    );
                  })}
                </div>
              ) : (
                <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
                  <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse">
                      <thead>
                        <tr className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-500">
                          <th className="py-3 px-5">Tautan &amp; Metadata</th>
                          <th className="py-3 px-4">Short URL (ceritakehidupan.web.id)</th>
                          <th className="py-3 px-4">Tujuan</th>
                          <th className="py-3 px-4 text-right">Klik</th>
                          <th className="py-3 px-5 text-right">Aksi</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 text-sm">
                        {filteredLinks.map((link) => {
                          const shortUrl = buildShortUrl(link.domain, link.prefix, link.slug);
                          const isDeleting = confirmDeleteId === link.id;
                          return (
                            <tr key={link.id} className="hover:bg-slate-50/70 transition-colors">
                              <td className="py-3.5 px-5 align-top max-w-xs">
                                <p className="font-medium text-slate-900 truncate">{link.title}</p>
                                <div className="flex items-center gap-1.5 text-xs text-slate-500 mt-0.5 flex-wrap">
                                  <span>{link.category || 'Umum'}</span>
                                  <span aria-hidden="true">·</span>
                                  <span className="font-mono">HTTP {link.redirectCode}</span>
                                  <span aria-hidden="true">·</span>
                                  <span
                                    className={
                                      link.status === 'active'
                                        ? 'text-emerald-700 font-medium'
                                        : 'text-amber-700 font-medium'
                                    }
                                  >
                                    {link.status === 'active' ? 'Aktif' : 'Dijeda'}
                                  </span>
                                  <span aria-hidden="true">·</span>
                                  <span>
                                    {link.syncedToGitlab ? 'Tersinkron GitLab' : 'Perlu Sync'}
                                  </span>
                                </div>
                              </td>

                              <td className="py-3.5 px-4 align-top whitespace-nowrap">
                                <div className="flex items-center gap-2">
                                  <span className="font-mono text-xs font-semibold text-blue-700">
                                    {formatShortPath(link.prefix, link.slug)}
                                  </span>
                                  <button
                                    type="button"
                                    onClick={() => void handleCopyShortUrl(link)}
                                    title={`Salin ${shortUrl}`}
                                    aria-label={`Salin ${shortUrl}`}
                                    className="p-1.5 text-slate-400 hover:text-slate-900 rounded hover:bg-slate-100 cursor-pointer"
                                  >
                                    {copiedId === link.id ? (
                                      <Check className="w-3.5 h-3.5 text-emerald-600" />
                                    ) : (
                                      <Copy className="w-3.5 h-3.5" />
                                    )}
                                  </button>
                                </div>
                                <p className="font-mono text-[11px] text-slate-400 mt-0.5">
                                  {shortUrl}
                                </p>
                              </td>

                              <td className="py-3.5 px-4 align-top max-w-[240px]">
                                <p className="font-mono text-xs text-slate-600 truncate" title={link.destinationUrl}>
                                  {link.destinationUrl}
                                </p>
                                {link.destinationUrl.replace(/\/+$/, '').toLowerCase() ===
                                  `https://${link.domain}`.toLowerCase() && (
                                  <p className="text-[11px] font-medium text-amber-700 mt-0.5">
                                    Tujuan masih ke beranda sendiri — klik Edit untuk mengganti URL tujuan.
                                  </p>
                                )}
                                {(link.utmSource || link.utmCampaign) && (
                                  <p className="font-mono text-[11px] text-slate-400 truncate mt-0.5">
                                    {[
                                      link.utmSource && `src=${link.utmSource}`,
                                      link.utmMedium && `med=${link.utmMedium}`,
                                      link.utmCampaign && `cmp=${link.utmCampaign}`,
                                    ]
                                      .filter(Boolean)
                                      .join(' · ')}
                                  </p>
                                )}
                              </td>

                              <td className="py-3.5 px-4 align-top text-right whitespace-nowrap">
                                <button
                                  type="button"
                                  onClick={() => {
                                    setSelectedAnalyticsLinkId(link.id);
                                    setActiveTab('analytics');
                                  }}
                                  className="font-mono tabular-nums text-sm font-bold text-slate-900 hover:text-blue-700 cursor-pointer"
                                  title="Lihat analitik klik tautan ini"
                                >
                                  {link.clickCount.toLocaleString('id-ID')}
                                </button>
                              </td>

                              <td className="py-3.5 px-5 align-top text-right whitespace-nowrap">
                                {isDeleting ? (
                                  <div className="inline-flex items-center gap-2">
                                    <button
                                      type="button"
                                      onClick={() => void handleDeleteLink(link)}
                                      className="px-2.5 py-1 text-xs font-semibold text-white bg-red-600 rounded hover:bg-red-700 cursor-pointer"
                                    >
                                      Hapus
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => setConfirmDeleteId(null)}
                                      className="px-2.5 py-1 text-xs font-medium text-slate-600 bg-slate-100 rounded hover:bg-slate-200 cursor-pointer"
                                    >
                                      Batal
                                    </button>
                                  </div>
                                ) : (
                                  <div className="inline-flex items-center gap-1">
                                    <a
                                      href={formatShortPath(link.prefix, encodeURIComponent(link.slug))}
                                      target="_blank"
                                      rel="noopener noreferrer"
                                      title="Uji redirect tautan ini"
                                      aria-label="Uji redirect tautan ini"
                                      className="p-2 text-slate-500 hover:text-blue-700 rounded-lg hover:bg-slate-100 transition-colors"
                                    >
                                      <ExternalLink className="w-4 h-4" />
                                    </a>
                                    <button
                                      type="button"
                                      onClick={() => void handleCreateNewSlugForLink(link)}
                                      disabled={duplicatingId === link.id}
                                      title="Buat slug baru untuk URL tujuan ini (1 klik)"
                                      aria-label="Buat slug baru untuk URL tujuan ini"
                                      className="p-2 text-slate-500 hover:text-blue-700 rounded-lg hover:bg-blue-50 transition-colors cursor-pointer disabled:opacity-50"
                                    >
                                      <CopyPlus className="w-4 h-4" />
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => setQrLink(link)}
                                      title="QR Code"
                                      aria-label="QR Code"
                                      className="p-2 text-slate-500 hover:text-slate-900 rounded-lg hover:bg-slate-100 transition-colors cursor-pointer"
                                    >
                                      <QrCode className="w-4 h-4" />
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setEditingLink(link);
                                        setFormModalOpen(true);
                                      }}
                                      title="Edit"
                                      aria-label="Edit"
                                      className="p-2 text-slate-500 hover:text-slate-900 rounded-lg hover:bg-slate-100 transition-colors cursor-pointer"
                                    >
                                      <Pencil className="w-4 h-4" />
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => void handleToggleStatus(link)}
                                      title={link.status === 'active' ? 'Jeda sementara' : 'Aktifkan kembali'}
                                      aria-label={link.status === 'active' ? 'Jeda sementara' : 'Aktifkan kembali'}
                                      className="p-2 text-slate-500 hover:text-slate-900 rounded-lg hover:bg-slate-100 transition-colors cursor-pointer"
                                    >
                                      {link.status === 'active' ? (
                                        <Pause className="w-4 h-4" />
                                      ) : (
                                        <Play className="w-4 h-4" />
                                      )}
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => setConfirmDeleteId(link.id)}
                                      title="Hapus"
                                      aria-label="Hapus"
                                      className="p-2 text-slate-500 hover:text-red-600 rounded-lg hover:bg-red-50 transition-colors cursor-pointer"
                                    >
                                      <Trash2 className="w-4 h-4" />
                                    </button>
                                  </div>
                                )}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </>
          )}

          {activeTab === 'analytics' && (
            <AnalyticsView
              links={links}
              clickEvents={clickEvents}
              selectedLinkId={selectedAnalyticsLinkId}
              onSelectLinkId={setSelectedAnalyticsLinkId}
              onRecordTestClick={handleRecordTestClick}
              onRefreshClicks={handleRefreshClicks}
            />
          )}

          {activeTab === 'gitlab' && profile && (
            <GitLabCloudflareView
              profile={profile}
              links={links}
              syncLogs={syncLogs}
              authFetch={authFetch}
              onSaveProfileConfig={handleSaveProfileConfig}
              onRecordSyncLog={handleRecordSyncLog}
            />
          )}
        </main>
      </div>

      <LinkFormModal
        isOpen={formModalOpen}
        editingLink={editingLink}
        defaultDomain={profile?.domain || 'ceritakehidupan.web.id'}
        defaultPrefix={profile?.defaultPrefix ?? ''}
        existingSlugs={links.map((l) => l.slug)}
        existingLinks={links}
        onClose={() => {
          setFormModalOpen(false);
          setEditingLink(null);
        }}
        onSubmit={handleSaveLink}
        onSubmitBatch={handleSaveLinksBatch}
      />

      <QrCodeModal link={qrLink} onClose={() => setQrLink(null)} />
    </div>
  );
}

const STATIC_ASSET_REGEX =
  /\.(js|mjs|css|map|png|jpe?g|gif|svg|ico|webp|woff2?|ttf|eot|json|xml|txt|html|pdf|webmanifest)$/i;

function RedirectResolver({ children }: { children: React.ReactNode }) {
  const cleanPath = useMemo(() => window.location.pathname.replace(/\/+$/, ''), []);

  const pathSegments = useMemo(() => {
    if (!cleanPath || cleanPath === '/' || cleanPath === '/index.html') return [];
    return cleanPath.split('/').filter(Boolean);
  }, [cleanPath]);

  const isSystemOrStaticPath = useMemo(() => {
    if (!cleanPath || cleanPath === '/' || cleanPath === '/index.html') return true;
    if (
      cleanPath.startsWith('/api/') ||
      cleanPath.startsWith('/assets/') ||
      cleanPath.startsWith('/src/') ||
      cleanPath.startsWith('/__') ||
      cleanPath.startsWith('/@') ||
      STATIC_ASSET_REGEX.test(cleanPath)
    ) {
      return true;
    }
    return false;
  }, [cleanPath]);

  const isCandidateSlugRoute =
    !isSystemOrStaticPath &&
    pathSegments.length >= 1 &&
    pathSegments.length <= 2 &&
    pathSegments[pathSegments.length - 1].length <= SCHEMA_LIMITS.slugMaxLength &&
    SCHEMA_LIMITS.slugPattern.test(pathSegments[pathSegments.length - 1]);

  const [checking, setChecking] = useState(!isSystemOrStaticPath);

  useEffect(() => {
    if (isSystemOrStaticPath) return;

    if (!isCandidateSlugRoute) {
      window.location.replace(ADSTERRA_FALLBACK_URL);
      return;
    }

    let active = true;
    const slugLower = pathSegments[pathSegments.length - 1].toLowerCase();
    const requestPrefix = pathSegments.length === 2 ? pathSegments[0].toLowerCase() : '';

    getDoc(doc(db, 'publicRedirects', slugLower))
      .then((snap) => {
        if (!active) return;
        if (snap.exists()) {
          const data = snap.data() as {
            prefix?: string;
            destinationUrl?: string;
            status?: string;
            utmSource?: string;
            utmMedium?: string;
            utmCampaign?: string;
            utmContent?: string;
          };
          const storedPrefix = normalizePrefix(data.prefix || '').toLowerCase();
          const prefixMatches = requestPrefix === '' || storedPrefix === requestPrefix;
          if (
            data.status === 'active' &&
            prefixMatches &&
            data.destinationUrl &&
            /^https?:\/\//i.test(data.destinationUrl)
          ) {
            const targetUrl = buildDestinationWithUtm({
              destinationUrl: data.destinationUrl,
              utmSource: data.utmSource || '',
              utmMedium: data.utmMedium || '',
              utmCampaign: data.utmCampaign || '',
              utmContent: data.utmContent || '',
            });
            window.location.replace(targetUrl);
            return;
          }
        }
        window.location.replace(ADSTERRA_FALLBACK_URL);
      })
      .catch(() => {
        if (active) {
          window.location.replace(ADSTERRA_FALLBACK_URL);
        }
      });

    return () => {
      active = false;
    };
  }, [isSystemOrStaticPath, isCandidateSlugRoute, pathSegments]);

  if (checking) {
    return (
      <div className="min-h-screen bg-[#F8FAFC] flex items-center justify-center p-6">
        <div className="text-center space-y-2">
          <p className="font-display text-base font-semibold text-slate-900">
            Mengarahkan tautan...
          </p>
          <p className="font-mono text-xs text-slate-500">
            ceritakehidupan.web.id/{pathSegments.join('/')}
          </p>
        </div>
      </div>
    );
  }

  return <>{children}</>;
}

export default function App() {
  return (
    <ErrorBoundary>
      <RedirectResolver>
        <WorkspaceApp />
      </RedirectResolver>
    </ErrorBoundary>
  );
}
