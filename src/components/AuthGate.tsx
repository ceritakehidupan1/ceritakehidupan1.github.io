import React, { useState } from 'react';
import { ArrowRight, BarChart3, GitBranch, Globe, Link2, QrCode, ShieldCheck } from 'lucide-react';

interface AuthGateProps {
  onSignIn: () => Promise<void>;
  notFoundSlug?: string | null;
  externalError?: string | null;
}

export const AuthGate: React.FC<AuthGateProps> = ({ onSignIn, notFoundSlug, externalError }) => {
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const activeError = externalError || errorMsg;

  const handleLogin = async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      await onSignIn();
    } catch (err) {
      const rawMessage =
        err instanceof Error ? err.message : 'Gagal masuk dengan akun Google. Silakan coba lagi.';
      if (rawMessage.includes('auth/unauthorized-domain')) {
        setErrorMsg(
          `Domain "${window.location.hostname}" belum terdaftar di Firebase Authorized domains. Tambahkan domain ini di Firebase Console → Authentication → Settings → Authorized domains.`
        );
      } else {
        setErrorMsg(rawMessage);
      }
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#F8FAFC] text-slate-900 flex flex-col">
      <header className="border-b border-slate-200 bg-white">
        <div className="max-w-6xl mx-auto px-6 h-16 flex items-center justify-between gap-8">
          <span className="font-display text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0">
            CeritaLink
          </span>
          <nav className="hidden md:flex items-center gap-6 text-sm font-medium text-slate-600">
            <a href="#alur-kerja" className="hover:text-slate-900 transition-colors whitespace-nowrap shrink-0">
              Alur Kerja
            </a>
            <a href="#gitlab-cloudflare" className="hover:text-slate-900 transition-colors whitespace-nowrap shrink-0">
              GitLab &amp; Cloudflare
            </a>
            <a href="#analitik" className="hover:text-slate-900 transition-colors whitespace-nowrap shrink-0">
              Analitik Klik
            </a>
          </nav>
          <button
            type="button"
            onClick={handleLogin}
            disabled={loading}
            className="px-4 py-2 text-sm font-medium text-white bg-blue-700 rounded-lg hover:bg-blue-800 transition-colors whitespace-nowrap shrink-0 disabled:opacity-60 cursor-pointer"
          >
            {loading ? 'Menghubungkan...' : 'Masuk Dashboard'}
          </button>
        </div>
      </header>

      <main className="flex-1 max-w-6xl w-full mx-auto px-6 py-12 lg:py-20">
        {notFoundSlug && (
          <div className="mb-8 p-4 bg-amber-50 border border-amber-200 rounded-xl text-sm text-amber-900">
            Slug <span className="font-mono font-medium">/{notFoundSlug}</span> belum terdaftar atau sedang dalam status dijeda. Masuk ke dashboard untuk mengelola tautan <span className="font-mono">ceritakehidupan.web.id</span>.
          </div>
        )}

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-12 items-stretch">
          <div className="lg:col-span-7 flex flex-col justify-center">
            <p className="text-xs font-medium text-blue-700 mb-3">
              Manajemen Tautan Domain · ceritakehidupan.web.id
            </p>
            <h1 className="font-display text-3xl sm:text-5xl font-bold tracking-tight text-slate-900 text-balance leading-[1.12] mb-5">
              Short link profesional dengan sinkronisasi GitLab dan analitik klik real-time.
            </h1>
            <p className="text-base text-slate-600 leading-relaxed max-w-xl mb-8">
              Kelola seluruh tautan ringkas untuk <span className="font-mono text-slate-900">ceritakehidupan.web.id</span> dari satu konsol terpadu. Bangun URL dengan parameter UTM, hasilkan QR Code resolusi tinggi, pantau performa klik pengunjung, dan deploy aturan redirect langsung ke repositori GitLab yang terhubung ke Cloudflare Pages.
            </p>

            {activeError && (
              <div className="mb-5 p-3.5 bg-red-50 border border-red-200 rounded-lg text-sm text-red-700">
                {activeError}
              </div>
            )}

            <div className="flex flex-wrap items-center gap-4">
              <button
                type="button"
                onClick={handleLogin}
                disabled={loading}
                className="inline-flex items-center gap-2.5 px-5 py-3 text-sm font-semibold text-white bg-blue-700 rounded-lg hover:bg-blue-800 transition-colors cursor-pointer disabled:opacity-60 whitespace-nowrap shrink-0"
              >
                <span>{loading ? 'Memproses Masuk...' : 'Masuk dengan Akun Google'}</span>
                <ArrowRight className="w-4 h-4" />
              </button>
              <span className="text-xs text-slate-500">
                Akses terbatas untuk pemilik situs
              </span>
            </div>
          </div>

          <div className="lg:col-span-5 flex flex-col justify-between bg-white border border-slate-200 rounded-xl p-6 sm:p-8">
            <div>
              <div className="flex items-center justify-between pb-4 mb-5 border-b border-slate-100">
                <span className="text-sm font-semibold text-slate-900">
                  Pratinjau Struktur Tautan
                </span>
                <span className="font-mono text-xs text-slate-500">HTTP 301 / 302</span>
              </div>

              <div className="space-y-4">
                <div className="p-4 bg-slate-50 border border-slate-200 rounded-lg">
                  <div className="flex items-center justify-between gap-2 mb-1.5">
                    <span className="font-mono text-sm font-semibold text-blue-700 truncate">
                      ceritakehidupan.web.id/artikel-baru
                    </span>
                    <span className="text-xs font-medium text-emerald-700 whitespace-nowrap">Aktif</span>
                  </div>
                  <p className="font-mono text-xs text-slate-500 truncate">
                    https://ceritakehidupan.web.id/blog/kisah-inspiratif?utm_source=instagram
                  </p>
                </div>

                <div className="p-4 bg-slate-50 border border-slate-200 rounded-lg">
                  <div className="flex items-center justify-between gap-2 mb-1.5">
                    <span className="font-mono text-sm font-semibold text-slate-900 truncate">
                      _redirects &amp; functions/[[path]].js
                    </span>
                    <span className="text-xs font-medium text-slate-600 whitespace-nowrap">Cloudflare Edge</span>
                  </div>
                  <p className="text-xs text-slate-600">
                    Commit otomatis ke cabang GitLab pilihan Anda untuk memicu build Cloudflare Pages tanpa konfigurasi manual berulang.
                  </p>
                </div>
              </div>
            </div>

            <div className="pt-5 mt-6 border-t border-slate-100 flex items-center justify-between text-xs text-slate-500">
              <span>Cloudflare Pages Ready</span>
              <span>·</span>
              <span>UTM Builder</span>
              <span>·</span>
              <span>QR SVG/PNG</span>
            </div>
          </div>
        </div>

        <section id="alur-kerja" className="mt-16 pt-12 border-t border-slate-200 grid grid-cols-1 md:grid-cols-3 gap-8">
          <div id="gitlab-cloudflare" className="space-y-2.5">
            <div className="w-9 h-9 rounded-lg bg-slate-100 border border-slate-200 flex items-center justify-center text-slate-800">
              <GitBranch className="w-4 h-4" />
            </div>
            <h2 className="font-display text-base font-semibold text-slate-900">
              01. Sinkronisasi GitLab ke Cloudflare
            </h2>
            <p className="text-sm text-slate-600 leading-relaxed">
              Hasilkan berkas <span className="font-mono text-slate-800">_redirects</span> dan Cloudflare Pages Functions secara otomatis lalu push langsung ke repositori GitLab Anda.
            </p>
          </div>

          <div id="analitik" className="space-y-2.5">
            <div className="w-9 h-9 rounded-lg bg-slate-100 border border-slate-200 flex items-center justify-center text-slate-800">
              <BarChart3 className="w-4 h-4" />
            </div>
            <h2 className="font-display text-base font-semibold text-slate-900">
              02. Analitik Klik Terperinci
            </h2>
            <p className="text-sm text-slate-600 leading-relaxed">
              Pantau grafik tren harian, sumber referrer (Instagram, WhatsApp, Google), jenis perangkat, sistem operasi, dan tautan dengan performa tertinggi.
            </p>
          </div>

          <div className="space-y-2.5">
            <div className="w-9 h-9 rounded-lg bg-slate-100 border border-slate-200 flex items-center justify-center text-slate-800">
              <QrCode className="w-4 h-4" />
            </div>
            <h2 className="font-display text-base font-semibold text-slate-900">
              03. UTM Builder &amp; QR Code Instan
            </h2>
            <p className="text-sm text-slate-600 leading-relaxed">
              Lampirkan parameter kampanye secara otomatis pada setiap tautan pendek dan unduh QR Code berkualitas tinggi dalam format PNG maupun SVG.
            </p>
          </div>
        </section>
      </main>

      <footer className="border-t border-slate-200 bg-white">
        <div className="max-w-6xl mx-auto px-6 py-5 flex flex-wrap items-center justify-between gap-4 text-xs text-slate-500">
          <div className="flex items-center gap-2">
            <Globe className="w-3.5 h-3.5 text-slate-400" />
            <span>ceritakehidupan.web.id</span>
          </div>
          <div className="flex items-center gap-4">
            <span className="inline-flex items-center gap-1.5">
              <Link2 className="w-3.5 h-3.5 text-slate-400" />
              <span>Redirect 301 &amp; 302</span>
            </span>
            <span className="inline-flex items-center gap-1.5">
              <ShieldCheck className="w-3.5 h-3.5 text-slate-400" />
              <span>Akses Terautentikasi</span>
            </span>
          </div>
        </div>
      </footer>
    </div>
  );
};
