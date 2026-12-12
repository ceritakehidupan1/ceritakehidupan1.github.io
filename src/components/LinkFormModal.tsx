import React, { useEffect, useMemo, useState } from 'react';
import { Check, Copy, RefreshCw, X } from 'lucide-react';
import {
  LinkFormPayload,
  LinkStatus,
  RedirectCode,
  SCHEMA_LIMITS,
  ShortLink,
} from '../types';
import { buildShortUrl, normalizePrefix } from '../utils/cloudflareGenerator';

interface LinkFormModalProps {
  isOpen: boolean;
  editingLink: ShortLink | null;
  defaultDomain: string;
  defaultPrefix: string;
  existingSlugs: string[];
  existingLinks?: ShortLink[];
  onClose: () => void;
  onSubmit: (payload: LinkFormPayload) => Promise<void>;
  onSubmitBatch?: (payloads: LinkFormPayload[]) => Promise<ShortLink[]>;
}

const CATEGORIES = ['Artikel', 'Kampanye', 'Media Sosial', 'Produk', 'Event', 'Umum'];
const MAX_MULTI_URLS = 100;

function generateRandomSlug(): string {
  const chars = 'abcdefghjkmnpqrstuvwxyz23456789';
  let result = '';
  for (let i = 0; i < 6; i += 1) {
    result += chars.charAt(Math.floor(Math.random() * chars.length));
  }
  return result;
}

function deriveTitleFromUrl(rawUrl: string, fallbackIndex: number): string {
  try {
    const parsed = new URL(rawUrl);
    const pathPart = parsed.pathname && parsed.pathname !== '/' ? parsed.pathname : '';
    const combined = `${parsed.hostname}${pathPart}`.replace(/\/+$/, '');
    return (combined || `Tautan #${fallbackIndex + 1}`).slice(0, SCHEMA_LIMITS.titleMaxLength);
  } catch {
    return `Tautan #${fallbackIndex + 1}`;
  }
}

export const LinkFormModal: React.FC<LinkFormModalProps> = ({
  isOpen,
  editingLink,
  defaultDomain,
  defaultPrefix,
  existingSlugs,
  existingLinks = [],
  onClose,
  onSubmit,
  onSubmitBatch,
}) => {
  const [entryMode, setEntryMode] = useState<'single' | 'multi'>('single');
  const [title, setTitle] = useState('');
  const [baseSlug, setBaseSlug] = useState('');
  const [useMp4Suffix, setUseMp4Suffix] = useState(false);
  const [prefix, setPrefix] = useState(defaultPrefix);
  const [domain, setDomain] = useState(defaultDomain);
  const [destinationUrl, setDestinationUrl] = useState('');
  const [category, setCategory] = useState('Artikel');
  const [status, setStatus] = useState<LinkStatus>('active');
  const [redirectCode, setRedirectCode] = useState<RedirectCode>(302);
  const [showUtm, setShowUtm] = useState(false);
  const [utmSource, setUtmSource] = useState('');
  const [utmMedium, setUtmMedium] = useState('');
  const [utmCampaign, setUtmCampaign] = useState('');
  const [utmContent, setUtmContent] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [selectedPresetId, setSelectedPresetId] = useState('');

  // Multi URL state
  const [multiUrlsText, setMultiUrlsText] = useState('');
  const [multiSlugMode, setMultiSlugMode] = useState<'random' | 'sequential'>('random');
  const [multiBaseSlug, setMultiBaseSlug] = useState('');
  const [multiSeedNonce, setMultiSeedNonce] = useState(0);
  const [createdBatch, setCreatedBatch] = useState<ShortLink[] | null>(null);
  const [copiedAllBatch, setCopiedAllBatch] = useState(false);
  const [copiedBatchItemId, setCopiedBatchItemId] = useState<string | null>(null);

  const savedPresets = useMemo(() => {
    const seen = new Set<string>();
    const list: ShortLink[] = [];
    const ownHome = `https://${(defaultDomain || 'ceritakehidupan.web.id').toLowerCase()}`;
    for (const item of existingLinks) {
      const normalized = item.destinationUrl.trim().replace(/\/+$/, '').toLowerCase();
      if (!normalized || normalized === ownHome || seen.has(normalized)) continue;
      seen.add(normalized);
      list.push(item);
      if (list.length >= 40) break;
    }
    return list;
  }, [existingLinks, defaultDomain]);

  useEffect(() => {
    if (!isOpen) return;
    setErrorMsg(null);
    setCreatedBatch(null);
    setCopiedAllBatch(false);
    setCopiedBatchItemId(null);

    if (editingLink) {
      setEntryMode('single');
      const rawSlug = editingLink.slug || '';
      const hasMp4 = rawSlug.toLowerCase().endsWith('.mp4');
      setTitle(editingLink.title);
      setBaseSlug(hasMp4 ? rawSlug.slice(0, -4) : rawSlug);
      setUseMp4Suffix(hasMp4);
      setPrefix(editingLink.prefix);
      setDomain(editingLink.domain);
      setDestinationUrl(editingLink.destinationUrl);
      setCategory(editingLink.category || 'Artikel');
      setStatus(editingLink.status);
      setRedirectCode(editingLink.redirectCode);
      setUtmSource(editingLink.utmSource || '');
      setUtmMedium(editingLink.utmMedium || '');
      setUtmCampaign(editingLink.utmCampaign || '');
      setUtmContent(editingLink.utmContent || '');
      setShowUtm(
        Boolean(
          editingLink.utmSource ||
            editingLink.utmMedium ||
            editingLink.utmCampaign ||
            editingLink.utmContent
        )
      );
    } else {
      setEntryMode('single');
      setTitle('');
      setBaseSlug(generateRandomSlug());
      setUseMp4Suffix(false);
      setPrefix(defaultPrefix);
      setDomain(defaultDomain);
      setDestinationUrl('');
      setCategory('Artikel');
      setStatus('active');
      setRedirectCode(302);
      setUtmSource('');
      setUtmMedium('');
      setUtmCampaign('');
      setUtmContent('');
      setShowUtm(false);
      setSelectedPresetId('');
      setMultiUrlsText('');
      setMultiSlugMode('random');
      setMultiBaseSlug('');
      setMultiSeedNonce((n) => n + 1);
    }
  }, [isOpen, editingLink, defaultDomain, defaultPrefix]);

  const handleSelectPreset = (presetId: string) => {
    setSelectedPresetId(presetId);
    const chosen = savedPresets.find((p) => p.id === presetId);
    if (!chosen) return;
    setTitle(chosen.title);
    setDestinationUrl(chosen.destinationUrl);
    setCategory(chosen.category || 'Artikel');
    setRedirectCode(chosen.redirectCode === 301 ? 301 : 302);
    setPrefix(chosen.prefix || '');
    setUseMp4Suffix(chosen.slug.toLowerCase().endsWith('.mp4'));
    setUtmSource(chosen.utmSource || '');
    setUtmMedium(chosen.utmMedium || '');
    setUtmCampaign(chosen.utmCampaign || '');
    setUtmContent(chosen.utmContent || '');
    setShowUtm(
      Boolean(chosen.utmSource || chosen.utmMedium || chosen.utmCampaign || chosen.utmContent)
    );
  };

  const cleanBaseSlug = baseSlug.trim();
  const cleanSlug = cleanBaseSlug ? (useMp4Suffix ? `${cleanBaseSlug}.mp4` : cleanBaseSlug) : '';
  const cleanPrefix = normalizePrefix(prefix);
  const cleanDomain = domain.trim().replace(/^https?:\/\//i, '').replace(/\/+$/, '');
  const previewShortUrl = buildShortUrl(
    cleanDomain,
    cleanPrefix,
    cleanSlug || (useMp4Suffix ? 'slug-anda.mp4' : 'slug-anda')
  );

  // Parse Multi URL lines & generate collision-free preview slugs
  const multiParsed = useMemo(() => {
    const rawLines = multiUrlsText
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter((line) => line.length > 0);

    const taken = new Set(existingSlugs.map((s) => s.toLowerCase()));
    const cleanPatternBase = multiBaseSlug.trim().replace(/[^a-zA-Z0-9_-]/g, '');
    const ownHomepage = `https://${cleanDomain}`.toLowerCase();

    let seqCounter = 1;
    const entries: Array<{
      index: number;
      url: string;
      slug: string;
      shortUrl: string;
      error: string | null;
    }> = [];

    for (let i = 0; i < rawLines.length; i += 1) {
      const lineUrl = rawLines[i];
      let lineError: string | null = null;
      if (
        !SCHEMA_LIMITS.destinationUrlPattern.test(lineUrl) ||
        lineUrl.length < SCHEMA_LIMITS.destinationUrlMinLength ||
        lineUrl.length > SCHEMA_LIMITS.destinationUrlMaxLength
      ) {
        lineError = `Baris ${i + 1}: URL wajib diawali https:// atau http://`;
      } else if (lineUrl.replace(/\/+$/, '').toLowerCase() === ownHomepage) {
        lineError = `Baris ${i + 1}: URL tidak boleh mengarah ke beranda ${cleanDomain} sendiri.`;
      }

      let generatedSlug = '';
      if (multiSlugMode === 'sequential' && cleanPatternBase) {
        while (seqCounter < 10000) {
          const base = `${cleanPatternBase.slice(0, SCHEMA_LIMITS.slugMaxLength - 12)}-${seqCounter}`;
          const candidate = useMp4Suffix ? `${base}.mp4` : base;
          seqCounter += 1;
          if (!taken.has(candidate.toLowerCase())) {
            generatedSlug = candidate;
            taken.add(candidate.toLowerCase());
            break;
          }
        }
      } else {
        for (let attempt = 0; attempt < 30; attempt += 1) {
          const rand = generateRandomSlug();
          const candidate = useMp4Suffix ? `${rand}.mp4` : rand;
          if (!taken.has(candidate.toLowerCase())) {
            generatedSlug = candidate;
            taken.add(candidate.toLowerCase());
            break;
          }
        }
        if (!generatedSlug) {
          const fallback = `${Date.now().toString(36).slice(-5)}${i}`;
          generatedSlug = useMp4Suffix ? `${fallback}.mp4` : fallback;
          taken.add(generatedSlug.toLowerCase());
        }
      }

      entries.push({
        index: i,
        url: lineUrl,
        slug: generatedSlug,
        shortUrl: buildShortUrl(cleanDomain, cleanPrefix, generatedSlug),
        error: lineError,
      });
    }

    return entries;
  }, [
    multiUrlsText,
    existingSlugs,
    multiSlugMode,
    multiBaseSlug,
    useMp4Suffix,
    cleanDomain,
    cleanPrefix,
    multiSeedNonce,
  ]);

  if (!isOpen) return null;

  const handleSaveSingle = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);

    const trimmedTitle = title.trim();
    const trimmedDest = destinationUrl.trim();

    if (!trimmedTitle || trimmedTitle.length > SCHEMA_LIMITS.titleMaxLength) {
      setErrorMsg(`Judul tautan wajib diisi (maksimal ${SCHEMA_LIMITS.titleMaxLength} karakter).`);
      return;
    }
    if (!cleanSlug || !SCHEMA_LIMITS.slugPattern.test(cleanSlug) || cleanSlug.length > SCHEMA_LIMITS.slugMaxLength) {
      setErrorMsg(
        'Slug hanya boleh berisi huruf, angka, tanda hubung (-), garis bawah (_), serta akhiran opsional .mp4.'
      );
      return;
    }
    if (!SCHEMA_LIMITS.prefixPattern.test(cleanPrefix) || cleanPrefix.length > SCHEMA_LIMITS.prefixMaxLength) {
      setErrorMsg('Prefix path hanya boleh berisi huruf, angka, garis miring (/), atau tanda hubung.');
      return;
    }
    if (!SCHEMA_LIMITS.domainPattern.test(cleanDomain) || cleanDomain.length > SCHEMA_LIMITS.domainMaxLength) {
      setErrorMsg('Format domain tidak valid (contoh: ceritakehidupan.web.id).');
      return;
    }
    if (
      !SCHEMA_LIMITS.destinationUrlPattern.test(trimmedDest) ||
      trimmedDest.length < SCHEMA_LIMITS.destinationUrlMinLength ||
      trimmedDest.length > SCHEMA_LIMITS.destinationUrlMaxLength
    ) {
      setErrorMsg('URL tujuan wajib diawali https:// atau http:// dan valid.');
      return;
    }
    const normalizedDest = trimmedDest.replace(/\/+$/, '').toLowerCase();
    const ownHomepage = `https://${cleanDomain}`.toLowerCase();
    if (normalizedDest === previewShortUrl.toLowerCase() || normalizedDest === ownHomepage) {
      setErrorMsg(
        `URL tujuan tidak boleh mengarah ke beranda ${cleanDomain} atau short link itu sendiri. Masukkan URL tujuan sebenarnya (misal: https://s.shopee.co.id/...).`
      );
      return;
    }

    const isDuplicateSlug = existingSlugs.some(
      (s) => s.toLowerCase() === cleanSlug.toLowerCase() && s.toLowerCase() !== editingLink?.slug.toLowerCase()
    );
    if (isDuplicateSlug) {
      setErrorMsg(`Slug "${cleanSlug}" sudah digunakan oleh tautan lain.`);
      return;
    }

    setSubmitting(true);
    try {
      await onSubmit({
        title: trimmedTitle,
        slug: cleanSlug,
        prefix: cleanPrefix,
        domain: cleanDomain,
        destinationUrl: trimmedDest,
        category: category.slice(0, SCHEMA_LIMITS.categoryMaxLength),
        status,
        redirectCode,
        utmSource: utmSource.trim().slice(0, SCHEMA_LIMITS.utmMaxLength),
        utmMedium: utmMedium.trim().slice(0, SCHEMA_LIMITS.utmMaxLength),
        utmCampaign: utmCampaign.trim().slice(0, SCHEMA_LIMITS.utmMaxLength),
        utmContent: utmContent.trim().slice(0, SCHEMA_LIMITS.utmMaxLength),
      });
      onClose();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal menyimpan short link.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleSaveMulti = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);

    if (!onSubmitBatch) {
      setErrorMsg('Fitur penyimpanan multi link belum tersedia.');
      return;
    }
    if (multiParsed.length === 0) {
      setErrorMsg('Masukkan minimal 1 URL tujuan (satu link per baris).');
      return;
    }
    if (multiParsed.length > MAX_MULTI_URLS) {
      setErrorMsg(`Maksimal ${MAX_MULTI_URLS} URL dalam satu kali pembuatan.`);
      return;
    }
    const firstError = multiParsed.find((item) => item.error !== null);
    if (firstError && firstError.error) {
      setErrorMsg(firstError.error);
      return;
    }
    if (multiSlugMode === 'sequential' && !multiBaseSlug.trim().replace(/[^a-zA-Z0-9_-]/g, '')) {
      setErrorMsg('Masukkan Slug Dasar untuk pola berurutan (contoh: promo), atau pilih Acak Otomatis.');
      return;
    }
    if (!SCHEMA_LIMITS.prefixPattern.test(cleanPrefix) || cleanPrefix.length > SCHEMA_LIMITS.prefixMaxLength) {
      setErrorMsg('Prefix path hanya boleh berisi huruf, angka, garis miring (/), atau tanda hubung.');
      return;
    }
    if (!SCHEMA_LIMITS.domainPattern.test(cleanDomain) || cleanDomain.length > SCHEMA_LIMITS.domainMaxLength) {
      setErrorMsg('Format domain tidak valid (contoh: ceritakehidupan.web.id).');
      return;
    }

    const baseTitle = title.trim();
    const payloads: LinkFormPayload[] = multiParsed.map((item, idx) => {
      const resolvedTitle = baseTitle
        ? (multiParsed.length > 1 ? `${baseTitle} #${idx + 1}` : baseTitle).slice(
            0,
            SCHEMA_LIMITS.titleMaxLength
          )
        : deriveTitleFromUrl(item.url, idx);

      return {
        title: resolvedTitle,
        slug: item.slug,
        prefix: cleanPrefix,
        domain: cleanDomain,
        destinationUrl: item.url,
        category: category.slice(0, SCHEMA_LIMITS.categoryMaxLength),
        status,
        redirectCode,
        utmSource: utmSource.trim().slice(0, SCHEMA_LIMITS.utmMaxLength),
        utmMedium: utmMedium.trim().slice(0, SCHEMA_LIMITS.utmMaxLength),
        utmCampaign: utmCampaign.trim().slice(0, SCHEMA_LIMITS.utmMaxLength),
        utmContent: utmContent.trim().slice(0, SCHEMA_LIMITS.utmMaxLength),
      };
    });

    setSubmitting(true);
    try {
      const created = await onSubmitBatch(payloads);
      setCreatedBatch(created);
      const allUrlsText = created
        .map((l) => buildShortUrl(l.domain, l.prefix, l.slug))
        .join('\n');
      try {
        await navigator.clipboard.writeText(allUrlsText);
        setCopiedAllBatch(true);
        setTimeout(() => setCopiedAllBatch(false), 2500);
      } catch {
        // Clipboard permission optional
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal menyimpan kumpulan short link.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleCopyAllCreated = async () => {
    if (!createdBatch || createdBatch.length === 0) return;
    const text = createdBatch
      .map((l) => buildShortUrl(l.domain, l.prefix, l.slug))
      .join('\n');
    await navigator.clipboard.writeText(text);
    setCopiedAllBatch(true);
    setTimeout(() => setCopiedAllBatch(false), 2200);
  };

  const handleCopySingleCreated = async (link: ShortLink) => {
    const shortUrl = buildShortUrl(link.domain, link.prefix, link.slug);
    await navigator.clipboard.writeText(shortUrl);
    setCopiedBatchItemId(link.id);
    setTimeout(() => setCopiedBatchItemId(null), 1800);
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/40 backdrop-blur-[1px] flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="link-modal-title"
    >
      <div className="bg-white border border-slate-200 rounded-xl w-full max-w-2xl max-h-[90vh] overflow-y-auto">
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200 sticky top-0 bg-white z-10">
          <div>
            <h2 id="link-modal-title" className="font-display text-lg font-bold text-slate-900">
              {editingLink
                ? 'Edit Short Link'
                : createdBatch
                ? `${createdBatch.length} Short Link Berhasil Dibuat`
                : 'Buat Short Link Baru'}
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Konfigurasi tautan ringkas untuk domain {cleanDomain || 'ceritakehidupan.web.id'}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup modal"
            className="w-9 h-9 rounded-lg flex items-center justify-center text-slate-500 hover:text-slate-900 hover:bg-slate-100 transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {createdBatch ? (
          <div className="p-6 space-y-5">
            <div className="p-4 bg-emerald-50 border border-emerald-200 rounded-xl flex flex-wrap items-center justify-between gap-3">
              <div>
                <p className="text-sm font-semibold text-emerald-900">
                  {createdBatch.length} short link aktif dan siap dibagikan
                </p>
                <p className="text-xs text-emerald-800 mt-0.5">
                  {copiedAllBatch
                    ? 'Seluruh short URL sudah otomatis disalin ke clipboard!'
                    : 'Klik "Salin Semua Short URL" atau salin satu per satu di bawah.'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => void handleCopyAllCreated()}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-emerald-700 rounded-lg hover:bg-emerald-800 transition-colors cursor-pointer whitespace-nowrap"
              >
                {copiedAllBatch ? (
                  <Check className="w-3.5 h-3.5" />
                ) : (
                  <Copy className="w-3.5 h-3.5" />
                )}
                <span>
                  {copiedAllBatch
                    ? 'Semua Disalin!'
                    : `Salin Semua Short URL (${createdBatch.length})`}
                </span>
              </button>
            </div>

            <div className="border border-slate-200 rounded-xl divide-y divide-slate-100 max-h-80 overflow-y-auto">
              {createdBatch.map((item, idx) => {
                const shortUrl = buildShortUrl(item.domain, item.prefix, item.slug);
                const isItemCopied = copiedBatchItemId === item.id;
                return (
                  <div
                    key={item.id}
                    className="px-4 py-3 flex items-center justify-between gap-3 hover:bg-slate-50"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <span className="font-mono text-[11px] text-slate-400 shrink-0">
                          #{idx + 1}
                        </span>
                        <span className="font-mono text-xs font-semibold text-blue-700 truncate">
                          {shortUrl}
                        </span>
                      </div>
                      <p className="font-mono text-[11px] text-slate-500 truncate mt-0.5 pl-6">
                        {item.destinationUrl}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => void handleCopySingleCreated(item)}
                      className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border transition-colors cursor-pointer shrink-0 ${
                        isItemCopied
                          ? 'bg-emerald-50 border-emerald-300 text-emerald-800'
                          : 'bg-white border-slate-300 text-slate-700 hover:bg-slate-100'
                      }`}
                    >
                      {isItemCopied ? (
                        <Check className="w-3.5 h-3.5 text-emerald-600" />
                      ) : (
                        <Copy className="w-3.5 h-3.5" />
                      )}
                      <span>{isItemCopied ? 'Disalin' : 'Salin'}</span>
                    </button>
                  </div>
                );
              })}
            </div>

            <div className="flex items-center justify-end gap-3 pt-4 border-t border-slate-200">
              <button
                type="button"
                onClick={() => {
                  setCreatedBatch(null);
                  setMultiUrlsText('');
                  setMultiSeedNonce((n) => n + 1);
                }}
                className="px-4 py-2.5 text-sm font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 transition-colors cursor-pointer"
              >
                Buat Batch Baru
              </button>
              <button
                type="button"
                onClick={onClose}
                className="px-5 py-2.5 text-sm font-semibold text-white bg-blue-700 rounded-lg hover:bg-blue-800 transition-colors cursor-pointer"
              >
                Selesai &amp; Tutup
              </button>
            </div>
          </div>
        ) : (
          <form
            onSubmit={entryMode === 'multi' && !editingLink ? handleSaveMulti : handleSaveSingle}
            className="p-6 space-y-5"
          >
            {!editingLink && (
              <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg w-fit">
                <button
                  type="button"
                  onClick={() => {
                    setEntryMode('single');
                    setErrorMsg(null);
                  }}
                  className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                    entryMode === 'single'
                      ? 'bg-white text-slate-900 shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Single URL (1 Link)
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setEntryMode('multi');
                    setErrorMsg(null);
                  }}
                  className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                    entryMode === 'multi'
                      ? 'bg-white text-slate-900 shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Multi URL (Banyak Link)
                </button>
              </div>
            )}

            {errorMsg && (
              <div className="p-3.5 bg-red-50 border border-red-200 rounded-lg text-sm text-red-700">
                {errorMsg}
              </div>
            )}

            {entryMode === 'single' || editingLink ? (
              <>
                <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-lg">
                  <p className="text-xs font-medium text-slate-500 mb-1">Pratinjau Tautan Pendek</p>
                  <p className="font-mono text-sm font-semibold text-blue-700 break-all">
                    {previewShortUrl}
                  </p>
                </div>

                {!editingLink && savedPresets.length > 0 && (
                  <div>
                    <label htmlFor="link-preset" className="block text-sm font-medium text-slate-700 mb-1.5">
                      Gunakan URL yang Pernah Dibuat (Opsional)
                    </label>
                    <select
                      id="link-preset"
                      value={selectedPresetId}
                      onChange={(e) => handleSelectPreset(e.target.value)}
                      className="w-full px-3.5 py-2.5 text-sm bg-slate-50 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600 focus:border-blue-600"
                    >
                      <option value="">-- Pilih URL sebelumnya untuk buat slug baru --</option>
                      {savedPresets.map((preset) => (
                        <option key={preset.id} value={preset.id}>
                          {preset.title} — {preset.destinationUrl}
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div className="sm:col-span-2">
                    <label htmlFor="link-title" className="block text-sm font-medium text-slate-700 mb-1.5">
                      Judul / Label Tautan
                    </label>
                    <input
                      id="link-title"
                      type="text"
                      value={title}
                      onChange={(e) => setTitle(e.target.value)}
                      maxLength={SCHEMA_LIMITS.titleMaxLength}
                      placeholder="Contoh: Promo Artikel Terbaru Ramadan"
                      className="w-full px-3.5 py-2.5 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600 focus:border-blue-600"
                      required
                    />
                  </div>

                  <div className="sm:col-span-2">
                    <label htmlFor="link-dest" className="block text-sm font-medium text-slate-700 mb-1.5">
                      URL Tujuan (Destination URL)
                    </label>
                    <input
                      id="link-dest"
                      type="url"
                      value={destinationUrl}
                      onChange={(e) => setDestinationUrl(e.target.value)}
                      maxLength={SCHEMA_LIMITS.destinationUrlMaxLength}
                      placeholder="https://s.shopee.co.id/... atau https://tujuan-anda.com/..."
                      className="w-full px-3.5 py-2.5 font-mono text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600 focus:border-blue-600"
                      required
                    />
                  </div>

                  <div>
                    <label htmlFor="link-prefix" className="block text-sm font-medium text-slate-700 mb-1.5">
                      Prefix Jalur (Opsional)
                    </label>
                    <input
                      id="link-prefix"
                      type="text"
                      value={prefix}
                      onChange={(e) => setPrefix(e.target.value)}
                      maxLength={SCHEMA_LIMITS.prefixMaxLength}
                      placeholder="Kosongkan untuk root / (contoh: /nz69u8)"
                      className="w-full px-3.5 py-2.5 font-mono text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600 focus:border-blue-600"
                    />
                  </div>

                  <div>
                    <label htmlFor="link-slug" className="block text-sm font-medium text-slate-700 mb-1.5">
                      Slug Pendek
                    </label>
                    <div className="flex gap-2">
                      <div className="flex-1 min-w-0 flex items-center bg-white border border-slate-300 rounded-lg focus-within:ring-2 focus-within:ring-blue-600 focus-within:border-blue-600 overflow-hidden">
                        <input
                          id="link-slug"
                          type="text"
                          value={baseSlug}
                          onChange={(e) => {
                            const raw = e.target.value;
                            if (raw.toLowerCase().endsWith('.mp4')) {
                              setUseMp4Suffix(true);
                              setBaseSlug(raw.slice(0, -4).replace(/[^a-zA-Z0-9_-]/g, ''));
                            } else {
                              setBaseSlug(raw.replace(/[^a-zA-Z0-9_-]/g, ''));
                            }
                          }}
                          maxLength={useMp4Suffix ? SCHEMA_LIMITS.slugMaxLength - 4 : SCHEMA_LIMITS.slugMaxLength}
                          placeholder="nz69u8"
                          className="flex-1 min-w-0 px-3.5 py-2.5 font-mono text-sm bg-transparent focus:outline-none"
                          required
                        />
                        {useMp4Suffix && (
                          <span className="pr-3 font-mono text-sm font-semibold text-blue-700 select-none shrink-0">
                            .mp4
                          </span>
                        )}
                      </div>
                      <button
                        type="button"
                        onClick={() => setBaseSlug(generateRandomSlug())}
                        title="Acak Slug"
                        className="px-3 py-2.5 text-slate-600 bg-slate-100 border border-slate-200 rounded-lg hover:bg-slate-200 transition-colors cursor-pointer shrink-0"
                      >
                        <RefreshCw className="w-4 h-4" />
                      </button>
                    </div>
                    <label className="mt-2 inline-flex items-center gap-2 text-xs text-slate-600 cursor-pointer select-none">
                      <input
                        type="checkbox"
                        checked={useMp4Suffix}
                        onChange={(e) => setUseMp4Suffix(e.target.checked)}
                        className="w-3.5 h-3.5 rounded border-slate-300 text-blue-700 focus:ring-blue-600"
                      />
                      <span>
                        Tambahkan akhiran <span className="font-mono font-semibold text-slate-800">.mp4</span> (contoh:{' '}
                        <span className="font-mono">{cleanBaseSlug || 'nz69u8'}.mp4</span>)
                      </span>
                    </label>
                  </div>
                </div>
              </>
            ) : (
              <div className="space-y-4">
                <div>
                  <div className="flex items-center justify-between gap-2 mb-1.5">
                    <label htmlFor="multi-urls" className="block text-sm font-medium text-slate-700">
                      Daftar URL Tujuan (1 Link per Baris, bisa &gt; 5 link)
                    </label>
                    <span className="font-mono tabular-nums text-xs text-slate-500">
                      {multiParsed.length} / {MAX_MULTI_URLS} URL
                    </span>
                  </div>
                  <textarea
                    id="multi-urls"
                    rows={6}
                    value={multiUrlsText}
                    onChange={(e) => setMultiUrlsText(e.target.value)}
                    placeholder={`https://s.shopee.co.id/6fjYGqNRQs\nhttps://mediacus.blogspot.com/\nhttps://s.shopee.co.id/produk-3\nhttps://s.shopee.co.id/produk-4\nhttps://s.shopee.co.id/produk-5`}
                    className="w-full px-3.5 py-2.5 font-mono text-xs bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600 focus:border-blue-600 leading-relaxed"
                    required
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label htmlFor="multi-title" className="block text-sm font-medium text-slate-700 mb-1.5">
                      Judul / Label Grup (Opsional)
                    </label>
                    <input
                      id="multi-title"
                      type="text"
                      value={title}
                      onChange={(e) => setTitle(e.target.value)}
                      maxLength={SCHEMA_LIMITS.titleMaxLength - 6}
                      placeholder="Otomatis dari domain URL jika kosong"
                      className="w-full px-3.5 py-2.5 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600 focus:border-blue-600"
                    />
                  </div>

                  <div>
                    <label htmlFor="multi-prefix" className="block text-sm font-medium text-slate-700 mb-1.5">
                      Prefix Jalur (Opsional)
                    </label>
                    <input
                      id="multi-prefix"
                      type="text"
                      value={prefix}
                      onChange={(e) => setPrefix(e.target.value)}
                      maxLength={SCHEMA_LIMITS.prefixMaxLength}
                      placeholder="Kosongkan untuk root /"
                      className="w-full px-3.5 py-2.5 font-mono text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600 focus:border-blue-600"
                    />
                  </div>
                </div>

                <div className="p-4 bg-slate-50 border border-slate-200 rounded-lg space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-slate-700">
                      Pola Slug Pendek untuk Semua Link
                    </span>
                    <button
                      type="button"
                      onClick={() => setMultiSeedNonce((n) => n + 1)}
                      className="inline-flex items-center gap-1.5 text-xs font-medium text-blue-700 hover:text-blue-800 cursor-pointer"
                    >
                      <RefreshCw className="w-3.5 h-3.5" />
                      <span>Acak Ulang Slug</span>
                    </button>
                  </div>

                  <div className="flex flex-wrap items-center gap-4 text-xs">
                    <label className="inline-flex items-center gap-2 cursor-pointer text-slate-700">
                      <input
                        type="radio"
                        name="multi-slug-mode"
                        checked={multiSlugMode === 'random'}
                        onChange={() => setMultiSlugMode('random')}
                        className="text-blue-700 focus:ring-blue-600"
                      />
                      <span>Acak Unik Otomatis (Contoh: /nz69u8)</span>
                    </label>
                    <label className="inline-flex items-center gap-2 cursor-pointer text-slate-700">
                      <input
                        type="radio"
                        name="multi-slug-mode"
                        checked={multiSlugMode === 'sequential'}
                        onChange={() => setMultiSlugMode('sequential')}
                        className="text-blue-700 focus:ring-blue-600"
                      />
                      <span>Slug Dasar Berurutan (Contoh: /promo-1, /promo-2)</span>
                    </label>
                  </div>

                  {multiSlugMode === 'sequential' && (
                    <div>
                      <input
                        type="text"
                        value={multiBaseSlug}
                        onChange={(e) => setMultiBaseSlug(e.target.value.replace(/[^a-zA-Z0-9_-]/g, ''))}
                        maxLength={50}
                        placeholder="Masukkan slug dasar, misal: shopee atau promo"
                        className="w-full px-3 py-2 font-mono text-xs bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                      />
                    </div>
                  )}

                  <label className="inline-flex items-center gap-2 text-xs text-slate-600 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={useMp4Suffix}
                      onChange={(e) => setUseMp4Suffix(e.target.checked)}
                      className="w-3.5 h-3.5 rounded border-slate-300 text-blue-700 focus:ring-blue-600"
                    />
                    <span>
                      Tambahkan akhiran <span className="font-mono font-semibold text-slate-800">.mp4</span> ke semua slug di batch ini
                    </span>
                  </label>
                </div>

                {multiParsed.length > 0 && (
                  <div className="border border-slate-200 rounded-lg overflow-hidden">
                    <div className="px-3.5 py-2 bg-slate-50 border-b border-slate-200 flex items-center justify-between text-xs font-medium text-slate-600">
                      <span>Pratinjau Hasil Slug ({multiParsed.length} tautan)</span>
                      <span className="font-mono text-[11px] text-slate-400">
                        {cleanDomain}
                      </span>
                    </div>
                    <div className="divide-y divide-slate-100 max-h-44 overflow-y-auto">
                      {multiParsed.map((item) => (
                        <div key={`${item.index}-${item.slug}`} className="px-3.5 py-2 text-xs flex items-center justify-between gap-3">
                          <div className="min-w-0 flex-1">
                            <p className="font-mono font-semibold text-blue-700 truncate">
                              #{item.index + 1} · {item.shortUrl}
                            </p>
                            <p className="font-mono text-[11px] text-slate-500 truncate">
                              {item.url}
                            </p>
                            {item.error && (
                              <p className="text-[11px] text-red-600 font-medium mt-0.5">
                                {item.error}
                              </p>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label htmlFor="link-category" className="block text-sm font-medium text-slate-700 mb-1.5">
                  Kategori
                </label>
                <select
                  id="link-category"
                  value={category}
                  onChange={(e) => setCategory(e.target.value)}
                  className="w-full px-3.5 py-2.5 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600 focus:border-blue-600"
                >
                  {CATEGORIES.map((cat) => (
                    <option key={cat} value={cat}>
                      {cat}
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label htmlFor="link-code" className="block text-sm font-medium text-slate-700 mb-1.5">
                    Kode HTTP
                  </label>
                  <select
                    id="link-code"
                    value={redirectCode}
                    onChange={(e) => setRedirectCode(Number(e.target.value) === 301 ? 301 : 302)}
                    className="w-full px-3 py-2.5 font-mono text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600 focus:border-blue-600"
                  >
                    <option value={302}>302 (Dinamis - Disarankan)</option>
                    <option value={301}>301 (Permanen - Di-cache Browser)</option>
                  </select>
                </div>

                <div>
                  <label htmlFor="link-status" className="block text-sm font-medium text-slate-700 mb-1.5">
                    Status
                  </label>
                  <select
                    id="link-status"
                    value={status}
                    onChange={(e) => setStatus(e.target.value === 'paused' ? 'paused' : 'active')}
                    className="w-full px-3 py-2.5 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600 focus:border-blue-600"
                  >
                    <option value="active">Aktif</option>
                    <option value="paused">Dijeda</option>
                  </select>
                </div>
              </div>
            </div>

            <div className="pt-2 border-t border-slate-200">
              <button
                type="button"
                onClick={() => setShowUtm((prev) => !prev)}
                className="text-sm font-medium text-blue-700 hover:text-blue-800 cursor-pointer"
              >
                {showUtm ? 'Sembunyikan Parameter UTM' : '+ Tambah Parameter UTM (Opsional)'}
              </button>

              {showUtm && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mt-4">
                  <div>
                    <label htmlFor="utm-source" className="block text-xs font-medium text-slate-600 mb-1">
                      utm_source
                    </label>
                    <input
                      id="utm-source"
                      type="text"
                      value={utmSource}
                      onChange={(e) => setUtmSource(e.target.value)}
                      maxLength={SCHEMA_LIMITS.utmMaxLength}
                      placeholder="instagram / newsletter"
                      className="w-full px-3 py-2 font-mono text-xs bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                    />
                  </div>
                  <div>
                    <label htmlFor="utm-medium" className="block text-xs font-medium text-slate-600 mb-1">
                      utm_medium
                    </label>
                    <input
                      id="utm-medium"
                      type="text"
                      value={utmMedium}
                      onChange={(e) => setUtmMedium(e.target.value)}
                      maxLength={SCHEMA_LIMITS.utmMaxLength}
                      placeholder="social / bio / qr"
                      className="w-full px-3 py-2 font-mono text-xs bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                    />
                  </div>
                  <div>
                    <label htmlFor="utm-campaign" className="block text-xs font-medium text-slate-600 mb-1">
                      utm_campaign
                    </label>
                    <input
                      id="utm-campaign"
                      type="text"
                      value={utmCampaign}
                      onChange={(e) => setUtmCampaign(e.target.value)}
                      maxLength={SCHEMA_LIMITS.utmMaxLength}
                      placeholder="ramadan_2026"
                      className="w-full px-3 py-2 font-mono text-xs bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                    />
                  </div>
                  <div>
                    <label htmlFor="utm-content" className="block text-xs font-medium text-slate-600 mb-1">
                      utm_content
                    </label>
                    <input
                      id="utm-content"
                      type="text"
                      value={utmContent}
                      onChange={(e) => setUtmContent(e.target.value)}
                      maxLength={SCHEMA_LIMITS.utmMaxLength}
                      placeholder="story_link"
                      className="w-full px-3 py-2 font-mono text-xs bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                    />
                  </div>
                </div>
              )}
            </div>

            <div className="flex items-center justify-end gap-3 pt-4 border-t border-slate-200">
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2.5 text-sm font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 transition-colors cursor-pointer"
              >
                Batal
              </button>
              <button
                type="submit"
                disabled={submitting || (entryMode === 'multi' && !editingLink && multiParsed.length === 0)}
                className="px-5 py-2.5 text-sm font-semibold text-white bg-blue-700 rounded-lg hover:bg-blue-800 transition-colors disabled:opacity-60 cursor-pointer"
              >
                {submitting
                  ? 'Menyimpan...'
                  : editingLink
                  ? 'Simpan Perubahan'
                  : entryMode === 'multi'
                  ? `Buat ${multiParsed.length} Short Link`
                  : 'Buat Short Link'}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
};
