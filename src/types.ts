import type { Timestamp } from 'firebase/firestore';

// Validation constants synchronized verbatim with firebase-blueprint.json
export const ADSTERRA_FALLBACK_URL =
  'https://asiafilm.org/4/06d4cd2cd1497f0432d380c572afbc69';

export const SCHEMA_LIMITS = {
  idMaxLength: 128,
  idPattern: /^[a-zA-Z0-9_-]+$/,
  slugMaxLength: 80,
  slugPattern: /^[a-zA-Z0-9_-]+(\.mp4)?$/,
  prefixMaxLength: 32,
  prefixPattern: /^[a-zA-Z0-9_/-]*$/,
  domainMaxLength: 120,
  domainPattern: /^[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$/,
  destinationUrlMinLength: 8,
  destinationUrlMaxLength: 2048,
  destinationUrlPattern: /^https?:\/\/.+/,
  titleMaxLength: 140,
  categoryMaxLength: 48,
  utmMaxLength: 100,
  gitlabHostMaxLength: 180,
  gitlabHostPattern: /^https:\/\/[a-zA-Z0-9.-]+$/,
  gitlabProjectIdMaxLength: 120,
  gitlabBranchMaxLength: 64,
  filePathMaxLength: 160,
  commitMessageMaxLength: 240,
} as const;

export type CloudflareMode = 'pages-redirects' | 'pages-functions' | 'worker';
export type LinkStatus = 'active' | 'paused';
export type RedirectCode = 301 | 302;
export type DeviceType = 'Desktop' | 'Mobile' | 'Tablet';
export type ClickSourceType = 'redirect' | 'qr' | 'cloudflare' | 'test';
export type WorkspaceTab = 'links' | 'analytics' | 'gitlab' | 'settings';

export interface UserProfile {
  uid: string;
  displayName: string;
  email: string;
  domain: string;
  defaultPrefix: string;
  gitlabHost: string;
  gitlabProjectId: string;
  gitlabBranch: string;
  redirectsFilePath: string;
  workerFilePath: string;
  cloudflareMode: CloudflareMode;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface ShortLink {
  id: string;
  ownerId: string;
  slug: string;
  prefix: string;
  domain: string;
  destinationUrl: string;
  title: string;
  category: string;
  status: LinkStatus;
  redirectCode: RedirectCode;
  utmSource: string;
  utmMedium: string;
  utmCampaign: string;
  utmContent: string;
  clickCount: number;
  syncedToGitlab: boolean;
  lastClickedAt?: Timestamp | null;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface ClickEvent {
  id: string;
  linkId: string;
  ownerId: string;
  slug: string;
  referrer: string;
  device: DeviceType;
  browser: string;
  os: string;
  country: string;
  sourceType: ClickSourceType;
  occurredAtIso: string;
  createdAt?: Timestamp;
}

export interface SyncLog {
  id: string;
  ownerId: string;
  provider: 'gitlab-api' | 'cloudflare-export';
  branch: string;
  commitSha: string;
  commitMessage: string;
  linkCount: number;
  status: 'success' | 'exported';
  targetFiles: string;
  createdAt?: Timestamp;
}

export interface LinkFormPayload {
  slug: string;
  prefix: string;
  domain: string;
  destinationUrl: string;
  title: string;
  category: string;
  status: LinkStatus;
  redirectCode: RedirectCode;
  utmSource: string;
  utmMedium: string;
  utmCampaign: string;
  utmContent: string;
}
