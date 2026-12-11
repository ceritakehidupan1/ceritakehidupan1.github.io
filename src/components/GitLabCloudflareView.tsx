import React, { useEffect, useMemo, useState } from 'react';
import { Check, Copy, Download, GitBranch, Globe, Send } from 'lucide-react';
import type { CloudflareMode, ShortLink, SyncLog, UserProfile } from '../types';
import {
  generateCloudflareFunctionCode,
  generateCloudflareRedirectsFile,
  generateLinksCsv,
  generateStandaloneWorkerCode,
} from '../utils/cloudflareGenerator';

interface GitLabCloudflareViewProps {
  profile: UserProfile;
  links: ShortLink[];
  syncLogs: SyncLog[];
  authFetch: (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>;
  onSaveProfileConfig: (updates: Partial<UserProfile>) => Promise<void>;
  onRecordSyncLog: (payload: {
    provider: 'gitlab-api' | 'cloudflare-export';
    branch: string;
    commitSha: string;
    commitMessage: string;
    linkCount: number;
    status: 'success' | 'exported';
    targetFiles: string;
  }) => Promise<void>;
}

type CodePreviewTab = 'redirects' | 'worker' | 'guide';

export const GitLabCloudflareView: React.FC<GitLabCloudflareViewProps> = ({
  profile,
  links,
  syncLogs,
  authFetch,
  onSaveProfileConfig,
  onRecordSyncLog,
}) => {
  const [domain, setDomain] = useState(profile.domain);
  const [defaultPrefix, setDefaultPrefix] = useState(profile.defaultPrefix);
  const [gitlabHost, setGitlabHost] = useState(profile.gitlabHost);
  const [gitlabProjectId, setGitlabProjectId] = useState(profile.gitlabProjectId);
  const [gitlabBranch, setGitlabBranch] = useState(profile.gitlabBranch);
  const [redirectsFilePath, setRedirectsFilePath] = useState(profile.redirectsFilePath);
  const [workerFilePath, setWorkerFilePath] = useState(profile.workerFilePath);
  const [cloudflareMode, setCloudflareMode] = useState<CloudflareMode>(profile.cloudflareMode);

  // GitLab PAT is held in React memory only and never saved to Firestore
  const [gitlabToken, setGitlabToken] = useState('');
  const [commitMessage, setCommitMessage] = useState(
    'chore(shortlink): perbarui aturan redirect ceritakehidupan.web.id'
  );
  const [appUrl, setAppUrl] = useState('');
  const [hasServerToken, setHasServerToken] = useState(false);

  const [codeTab, setCodeTab] = useState<CodePreviewTab>('redirects');
  const [copiedTab, setCopiedTab] = useState<string | null>(null);
  const [savingConfig, setSavingConfig] = useState(false);
  const [testingConn, setTestingConn] = useState(false);
  const [pushingCommit, setPushingCommit] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  useEffect(() => {
    setDomain(profile.domain);
    setDefaultPrefix(profile.defaultPrefix);
    setGitlabHost(profile.gitlabHost);
    setGitlabProjectId(profile.gitlabProjectId);
    setGitlabBranch(profile.gitlabBranch);
    setRedirectsFilePath(profile.redirectsFilePath);
    setWorkerFilePath(profile.workerFilePath);
    setCloudflareMode(profile.cloudflareMode);
  }, [profile]);

  useEffect(() => {
    authFetch('/api/app-info')
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (data) {
          setAppUrl(data.appUrl || window.location.origin);
          setHasServerToken(Boolean(data.hasServerGitlabToken));
        }
      })
      .catch(() => {
        setAppUrl(window.location.origin);
      });
  }, [authFetch]);

  const redirectsContent = useMemo(
    () => generateCloudflareRedirectsFile(links, domain),
    [links, domain]
  );

  const workerContent = useMemo(() => {
    const webhookBase = appUrl || window.location.origin;
    if (cloudflareMode === 'worker') {
      return generateStandaloneWorkerCode(links, {
        domain,
        analyticsWebhookBaseUrl: webhookBase,
      });
    }
    return generateCloudflareFunctionCode(links, {
      domain,
      defaultPrefix,
      analyticsWebhookBaseUrl: webhookBase,
    });
  }, [links, domain, defaultPrefix, cloudflareMode, appUrl]);

  const activeLinksCount = useMemo(
    () => links.filter((l) => l.status === 'active').length,
    [links]
  );

  const handleSaveConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    setSavingConfig(true);
    try {
      await onSaveProfileConfig({
        domain: domain.trim().replace(/^https?:\/\//i, '').replace(/\/+$/, ''),
        defaultPrefix: defaultPrefix.trim().replace(/^\/+|\/+$/g, ''),
        gitlabHost: gitlabHost.trim().replace(/\/+$/, ''),
        gitlabProjectId: gitlabProjectId.trim(),
        gitlabBranch: gitlabBranch.trim() || 'main',
        redirectsFilePath: redirectsFilePath.trim() || 'public/_redirects',
        workerFilePath: workerFilePath.trim() || 'functions/[[path]].js',
        cloudflareMode,
      });
      setFeedback({ type: 'success', text: 'Konfigurasi GitLab & Cloudflare berhasil disimpan.' });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Gagal menyimpan konfigurasi.',
      });
    } finally {
      setSavingConfig(false);
    }
  };

  const handleTestGitlab = async () => {
    setFeedback(null);
    setTestingConn(true);
    try {
      const res = await authFetch('/api/gitlab/test', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          gitlabHost: gitlabHost.trim(),
          projectId: gitlabProjectId.trim(),
          token: gitlabToken.trim(),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Koneksi GitLab gagal.');
      }
      setFeedback({
        type: 'success',
        text: `Terhubung ke repositori ${data.projectName} (cabang bawaan: ${data.defaultBranch}, visibilitas: ${data.visibility}).`,
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Gagal menguji koneksi GitLab.',
      });
    } finally {
      setTestingConn(false);
    }
  };

  const handlePushToGitlab = async () => {
    setFeedback(null);
    setPushingCommit(true);
    try {
      const filesToCommit: Array<{ filePath: string; content: string }> = [];
      if (cloudflareMode === 'pages-redirects' || cloudflareMode === 'pages-functions') {
        filesToCommit.push({
          filePath: redirectsFilePath.trim() || 'public/_redirects',
          content: redirectsContent,
        });
      }
      if (cloudflareMode === 'pages-functions' || cloudflareMode === 'worker') {
        filesToCommit.push({
          filePath: workerFilePath.trim() || 'functions/[[path]].js',
          content: workerContent,
        });
      }

      const res = await authFetch('/api/gitlab/commit', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          gitlabHost: gitlabHost.trim(),
          projectId: gitlabProjectId.trim(),
          branch: gitlabBranch.trim() || 'main',
          token: gitlabToken.trim(),
          commitMessage: commitMessage.trim(),
          files: filesToCommit,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Gagal melakukan commit ke GitLab.');
      }

      await onRecordSyncLog({
        provider: 'gitlab-api',
        branch: gitlabBranch.trim() || 'main',
        commitSha: data.shortId || data.commitId || 'committed',
        commitMessage: commitMessage.trim().slice(0, 240),
        linkCount: activeLinksCount,
        status: 'success',
        targetFiles: filesToCommit.map((f) => f.filePath).join(', ').slice(0, 200),
      });

      setFeedback({
        type: 'success',
        text: `Berhasil commit (${data.shortId}) ke branch ${gitlabBranch}. Cloudflare Pages akan otomatis membangun dan mempublikasikan perubahan.`,
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Gagal push perubahan ke GitLab.',
      });
    } finally {
      setPushingCommit(false);
    }
  };

  const handleCopyCode = async (key: string, text: string) => {
    await navigator.clipboard.writeText(text);
    setCopiedTab(key);
    setTimeout(() => setCopiedTab(null), 1800);
  };

  const handleDownloadFile = async (filename: string, content: string, mime = 'text/plain;charset=utf-8') => {
    const blob = new Blob([content], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);

    await onRecordSyncLog({
      provider: 'cloudflare-export',
      branch: gitlabBranch || 'main',
      commitSha: 'local-export',
      commitMessage: `Ekspor manual ${filename}`,
      linkCount: activeLinksCount,
      status: 'exported',
      targetFiles: filename,
    });
  };

  return (
    <div className="space-y-6">
      {feedback && (
        <div
          className={`p-4 rounded-xl border text-sm ${
            feedback.type === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
              : 'bg-red-50 border-red-200 text-red-800'
          }`}
        >
          {feedback.text}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left: GitLab & Cloudflare Config Form */}
        <form
          onSubmit={handleSaveConfig}
          className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-6 space-y-4"
        >
          <div className="pb-3 border-b border-slate-100">
            <h2 className="font-display text-base font-semibold text-slate-900">
              Konfigurasi GitLab &amp; Cloudflare
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Hubungkan repositori GitLab yang terpasang ke Cloudflare Pages untuk {domain}
            </p>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label htmlFor="cfg-domain" className="block text-xs font-medium text-slate-700 mb-1">
                Domain Website
              </label>
              <input
                id="cfg-domain"
                type="text"
                value={domain}
                onChange={(e) => setDomain(e.target.value)}
                maxLength={120}
                className="w-full px-3 py-2 font-mono text-xs bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                required
              />
            </div>

            <div>
              <label htmlFor="cfg-prefix" className="block text-xs font-medium text-slate-700 mb-1">
                Prefix Default
              </label>
              <input
                id="cfg-prefix"
                type="text"
                value={defaultPrefix}
                onChange={(e) => setDefaultPrefix(e.target.value)}
                maxLength={32}
                placeholder="Kosongkan untuk root /"
                className="w-full px-3 py-2 font-mono text-xs bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>
          </div>

          <div>
            <label htmlFor="cfg-mode" className="block text-xs font-medium text-slate-700 mb-1">
              Mode Redirect Cloudflare
            </label>
            <select
              id="cfg-mode"
              value={cloudflareMode}
              onChange={(e) => setCloudflareMode(e.target.value as CloudflareMode)}
              className="w-full px-3 py-2 text-xs bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
            >
              <option value="pages-functions">
                Cloudflare Pages (_redirects + Functions Analitik)
              </option>
              <option value="pages-redirects">
                Cloudflare Pages Statis (_redirects saja)
              </option>
              <option value="worker">
                Cloudflare Worker (_worker.js Mandiri)
              </option>
            </select>
          </div>

          <div>
            <label htmlFor="cfg-host" className="block text-xs font-medium text-slate-700 mb-1">
              Host GitLab
            </label>
            <input
              id="cfg-host"
              type="url"
              value={gitlabHost}
              onChange={(e) => setGitlabHost(e.target.value)}
              maxLength={180}
              placeholder="https://gitlab.com"
              className="w-full px-3 py-2 font-mono text-xs bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
              required
            />
          </div>

          <div className="grid grid-cols-3 gap-3">
            <div className="col-span-2">
              <label htmlFor="cfg-project" className="block text-xs font-medium text-slate-700 mb-1">
                Project ID / Path GitLab
              </label>
              <input
                id="cfg-project"
                type="text"
                value={gitlabProjectId}
                onChange={(e) => setGitlabProjectId(e.target.value)}
                maxLength={120}
                placeholder="username/ceritakehidupan"
                className="w-full px-3 py-2 font-mono text-xs bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>

            <div>
              <label htmlFor="cfg-branch" className="block text-xs font-medium text-slate-700 mb-1">
                Branch
              </label>
              <input
                id="cfg-branch"
                type="text"
                value={gitlabBranch}
                onChange={(e) => setGitlabBranch(e.target.value)}
                maxLength={64}
                placeholder="main"
                className="w-full px-3 py-2 font-mono text-xs bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                required
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label htmlFor="cfg-redirects-path" className="block text-xs font-medium text-slate-700 mb-1">
                Path File _redirects
              </label>
              <input
                id="cfg-redirects-path"
                type="text"
                value={redirectsFilePath}
                onChange={(e) => setRedirectsFilePath(e.target.value)}
                maxLength={160}
                className="w-full px-3 py-2 font-mono text-xs bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                required
              />
            </div>
            <div>
              <label htmlFor="cfg-worker-path" className="block text-xs font-medium text-slate-700 mb-1">
                Path File Function / Worker
              </label>
              <input
                id="cfg-worker-path"
                type="text"
                value={workerFilePath}
                onChange={(e) => setWorkerFilePath(e.target.value)}
                maxLength={160}
                className="w-full px-3 py-2 font-mono text-xs bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                required
              />
            </div>
          </div>

          <div className="pt-2 border-t border-slate-100">
            <label htmlFor="cfg-token" className="block text-xs font-medium text-slate-700 mb-1">
              GitLab Personal Access Token (scope: api)
            </label>
            <input
              id="cfg-token"
              type="password"
              value={gitlabToken}
              onChange={(e) => setGitlabToken(e.target.value)}
              placeholder={
                hasServerToken
                  ? 'Sudah tersedia di server (opsional isi ulang)'
                  : 'glpat-xxxxxxxxxxxxxxxxxxxx'
              }
              autoComplete="off"
              className="w-full px-3 py-2 font-mono text-xs bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
            />
            <p className="text-[11px] text-slate-500 mt-1">
              Token hanya diproses di sesi aktif untuk mengirim commit dan tidak disimpan ke database.
            </p>
          </div>

          <div>
            <label htmlFor="cfg-commit-msg" className="block text-xs font-medium text-slate-700 mb-1">
              Pesan Commit GitLab
            </label>
            <input
              id="cfg-commit-msg"
              type="text"
              value={commitMessage}
              onChange={(e) => setCommitMessage(e.target.value)}
              maxLength={220}
              className="w-full px-3 py-2 text-xs bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2.5 pt-2">
            <button
              type="submit"
              disabled={savingConfig}
              className="px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 transition-colors cursor-pointer whitespace-nowrap"
            >
              {savingConfig ? 'Menyimpan...' : 'Simpan Pengaturan'}
            </button>
            <button
              type="button"
              onClick={handleTestGitlab}
              disabled={testingConn}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-slate-700 bg-slate-100 border border-slate-200 rounded-lg hover:bg-slate-200 transition-colors cursor-pointer whitespace-nowrap"
            >
              <GitBranch className="w-3.5 h-3.5" />
              <span>{testingConn ? 'Menguji...' : 'Uji Koneksi'}</span>
            </button>
            <button
              type="button"
              onClick={handlePushToGitlab}
              disabled={pushingCommit}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-blue-700 rounded-lg hover:bg-blue-800 transition-colors cursor-pointer whitespace-nowrap ml-auto"
            >
              <Send className="w-3.5 h-3.5" />
              <span>{pushingCommit ? 'Mengirim Commit...' : 'Push ke GitLab'}</span>
            </button>
          </div>
        </form>

        {/* Right: Generated Cloudflare Files & Deployment Guide */}
        <div className="lg:col-span-7 bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-6 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
              <button
                type="button"
                onClick={() => setCodeTab('redirects')}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  codeTab === 'redirects'
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                _redirects
              </button>
              <button
                type="button"
                onClick={() => setCodeTab('worker')}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  codeTab === 'worker'
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Cloudflare Function / Worker
              </button>
              <button
                type="button"
                onClick={() => setCodeTab('guide')}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  codeTab === 'guide'
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Panduan Setup
              </button>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() =>
                  handleDownloadFile('ceritakehidupan-links.csv', generateLinksCsv(links), 'text/csv;charset=utf-8')
                }
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 transition-colors cursor-pointer whitespace-nowrap"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Ekspor CSV</span>
              </button>
            </div>
          </div>

          {codeTab === 'redirects' && (
            <div className="p-6 space-y-3">
              <div className="flex items-center justify-between gap-3">
                <p className="font-mono text-xs text-slate-600">
                  Target file: <strong className="text-slate-900">{redirectsFilePath}</strong>
                </p>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => handleCopyCode('redirects', redirectsContent)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 rounded-lg hover:bg-slate-200 cursor-pointer whitespace-nowrap"
                  >
                    {copiedTab === 'redirects' ? (
                      <Check className="w-3.5 h-3.5 text-emerald-600" />
                    ) : (
                      <Copy className="w-3.5 h-3.5" />
                    )}
                    <span>{copiedTab === 'redirects' ? 'Disalin' : 'Salin'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDownloadFile('_redirects', redirectsContent)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-slate-900 rounded-lg hover:bg-slate-800 cursor-pointer whitespace-nowrap"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>Unduh</span>
                  </button>
                </div>
              </div>
              <pre className="p-4 bg-slate-950 text-slate-100 rounded-xl font-mono text-xs leading-relaxed overflow-x-auto max-h-96">
                {redirectsContent}
              </pre>
            </div>
          )}

          {codeTab === 'worker' && (
            <div className="p-6 space-y-3">
              <div className="flex items-center justify-between gap-3">
                <p className="font-mono text-xs text-slate-600">
                  Target file: <strong className="text-slate-900">{workerFilePath}</strong>
                </p>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => handleCopyCode('worker', workerContent)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 rounded-lg hover:bg-slate-200 cursor-pointer whitespace-nowrap"
                  >
                    {copiedTab === 'worker' ? (
                      <Check className="w-3.5 h-3.5 text-emerald-600" />
                    ) : (
                      <Copy className="w-3.5 h-3.5" />
                    )}
                    <span>{copiedTab === 'worker' ? 'Disalin' : 'Salin'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      handleDownloadFile(
                        cloudflareMode === 'worker' ? '_worker.js' : '[[path]].js',
                        workerContent,
                        'application/javascript;charset=utf-8'
                      )
                    }
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-slate-900 rounded-lg hover:bg-slate-800 cursor-pointer whitespace-nowrap"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>Unduh</span>
                  </button>
                </div>
              </div>
              <pre className="p-4 bg-slate-950 text-slate-100 rounded-xl font-mono text-xs leading-relaxed overflow-x-auto max-h-96">
                {workerContent}
              </pre>
            </div>
          )}

          {codeTab === 'guide' && (
            <div className="p-6 space-y-5 text-sm text-slate-700 leading-relaxed">
              <div className="flex items-start gap-3">
                <Globe className="w-5 h-5 text-blue-700 shrink-0 mt-0.5" />
                <div>
                  <h3 className="font-display font-semibold text-slate-900 mb-1">
                    Alur Otomatis GitLab → Cloudflare Pages ({domain})
                  </h3>
                  <p className="text-xs text-slate-600">
                    Karena website Anda menggunakan GitLab yang terhubung ke Cloudflare Pages, setiap commit yang dikirim dari panel ini otomatis memicu proses build dan deploy di edge Cloudflare.
                  </p>
                </div>
              </div>

              <ol className="space-y-3 text-xs text-slate-700 list-decimal pl-5">
                <li>
                  <strong className="text-slate-900">Siapkan GitLab Personal Access Token:</strong> Di GitLab, buka{' '}
                  <span className="font-mono text-slate-900">Preferences → Access Tokens</span>, buat token baru dengan cakupan{' '}
                  <span className="font-mono text-slate-900">api</span>.
                </li>
                <li>
                  <strong className="text-slate-900">Sesuaikan Path File:</strong> Jika website Anda dibangun dengan Vite/Next/Astro/Hugo, letakkan file{' '}
                  <span className="font-mono text-slate-900">_redirects</span> di folder output statis (misalnya{' '}
                  <span className="font-mono text-slate-900">public/_redirects</span>) agar ikut disalin ke folder build Cloudflare Pages.
                </li>
                <li>
                  <strong className="text-slate-900">Aktifkan Cloudflare Pages Functions (Direkomendasikan):</strong> Simpan skrip ke{' '}
                  <span className="font-mono text-slate-900">functions/[[path]].js</span>. Saat pengunjung membuka{' '}
                  <span className="font-mono text-slate-900">
                    https://{domain}/{defaultPrefix ? `${defaultPrefix}/` : ''}slug
                  </span>{' '}
                  atau akhiran <span className="font-mono text-slate-900">.mp4</span>, Cloudflare langsung melakukan redirect dan mencatat analitik klik tanpa memperlambat pengunjung. Slug acak atau tidak terdaftar otomatis diarahkan ke DirectLink Adsterra.
                </li>
                <li>
                  <strong className="text-slate-900">Push &amp; Verifikasi:</strong> Klik tombol{' '}
                  <strong className="text-slate-900">Push ke GitLab</strong> dan pantau status deployment di dashboard Cloudflare Pages.
                </li>
              </ol>
            </div>
          )}
        </div>
      </div>

      {/* Sync Logs History */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
          <div>
            <h3 className="font-display text-sm font-semibold text-slate-900">
              Riwayat Sinkronisasi &amp; Ekspor
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Catatan commit ke GitLab dan ekspor berkas Cloudflare
            </p>
          </div>
          <span className="font-mono tabular-nums text-xs text-slate-500">
            {syncLogs.length} aktivitas
          </span>
        </div>

        {syncLogs.length === 0 ? (
          <div className="p-8 text-center text-xs text-slate-500">
            Belum ada riwayat sinkronisasi. Klik &ldquo;Push ke GitLab&rdquo; atau unduh file untuk mencatat riwayat.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-500">
                  <th className="py-3 px-4">Waktu</th>
                  <th className="py-3 px-4">Metode</th>
                  <th className="py-3 px-4">Branch · SHA</th>
                  <th className="py-3 px-4">Berkas Target</th>
                  <th className="py-3 px-4">Pesan</th>
                  <th className="py-3 px-4 text-right">Tautan</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {syncLogs.map((log) => (
                  <tr key={log.id} className="hover:bg-slate-50 h-10">
                    <td className="py-2.5 px-4 font-mono tabular-nums text-slate-600 whitespace-nowrap">
                      {log.createdAt?.toDate
                        ? log.createdAt.toDate().toLocaleString('id-ID', {
                            day: '2-digit',
                            month: 'short',
                            hour: '2-digit',
                            minute: '2-digit',
                          })
                        : 'Baru saja'}
                    </td>
                    <td className="py-2.5 px-4 font-medium text-slate-800 whitespace-nowrap">
                      {log.provider === 'gitlab-api' ? 'GitLab Commit' : 'Ekspor Berkas'}
                    </td>
                    <td className="py-2.5 px-4 font-mono text-slate-600 whitespace-nowrap">
                      {log.branch} · {log.commitSha.slice(0, 8)}
                    </td>
                    <td className="py-2.5 px-4 font-mono text-slate-700 whitespace-nowrap">
                      {log.targetFiles}
                    </td>
                    <td className="py-2.5 px-4 text-slate-600 max-w-xs truncate">
                      {log.commitMessage}
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums text-slate-900 whitespace-nowrap">
                      {log.linkCount}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};
