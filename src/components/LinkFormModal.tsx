import React, { useEffect, useMemo, useState } from 'react';
import { RefreshCw, X } from 'lucide-react';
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
}

const CATEGORIES = ['Artikel', 'Kampanye', 'Media Sosial', 'Produk', 'Event', 'Umum'];

function generateRandomSlug(): string {
  const chars = 'abcdefghjkmnpqrstuvwxyz23456789';
  let result = '';
  for (let i = 0; i < 6; i += 1) {
    result += chars.charAt(Math.floor(Math.random() * chars.length));
  }
  return result;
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
}) => {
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
    if (editingLink) {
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

  if (!isOpen) return null;

  const cleanBaseSlug = baseSlug.trim();
  const cleanSlug = cleanBaseSlug ? (useMp4Suffix ? `${cleanBaseSlug}.mp4` : cleanBaseSlug) : '';
  const cleanPrefix = normalizePrefix(prefix);
  const cleanDomain = domain.trim().replace(/^https?:\/\//i, '').replace(/\/+$/, '');
  const previewShortUrl = buildShortUrl(
    cleanDomain,
    cleanPrefix,
    cleanSlug || (useMp4Suffix ? 'slug-anda.mp4' : 'slug-anda')
  );

  const handleSave = async (e: React.FormEvent) => {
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
              {editingLink ? 'Edit Short Link' : 'Buat Short Link Baru'}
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

        <form onSubmit={handleSave} className="p-6 space-y-5">
          {errorMsg && (
            <div className="p-3.5 bg-red-50 border border-red-200 rounded-lg text-sm text-red-700">
              {errorMsg}
            </div>
          )}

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
              disabled={submitting}
              className="px-5 py-2.5 text-sm font-semibold text-white bg-blue-700 rounded-lg hover:bg-blue-800 transition-colors disabled:opacity-60 cursor-pointer"
            >
              {submitting ? 'Menyimpan...' : editingLink ? 'Simpan Perubahan' : 'Buat Short Link'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
