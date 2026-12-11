import React, { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { Check, Copy, Download, X } from 'lucide-react';
import type { ShortLink } from '../types';
import { buildShortUrl } from '../utils/cloudflareGenerator';

interface QrCodeModalProps {
  link: ShortLink | null;
  onClose: () => void;
}

export const QrCodeModal: React.FC<QrCodeModalProps> = ({ link, onClose }) => {
  const [pngDataUrl, setPngDataUrl] = useState<string>('');
  const [svgMarkup, setSvgMarkup] = useState<string>('');
  const [darkColor, setDarkColor] = useState('#0F172A');
  const [copied, setCopied] = useState(false);

  const shortUrl = link ? buildShortUrl(link.domain, link.prefix, link.slug) : '';
  const qrTargetUrl = shortUrl ? `${shortUrl}?src=qr` : '';

  useEffect(() => {
    if (!qrTargetUrl) return;
    let active = true;

    Promise.all([
      QRCode.toDataURL(qrTargetUrl, {
        width: 512,
        margin: 2,
        color: { dark: darkColor, light: '#FFFFFF' },
      }),
      QRCode.toString(qrTargetUrl, {
        type: 'svg',
        margin: 2,
        color: { dark: darkColor, light: '#FFFFFF' },
      }),
    ])
      .then(([png, svg]) => {
        if (!active) return;
        setPngDataUrl(png);
        setSvgMarkup(svg);
      })
      .catch((err) => {
        console.error('QR generation failed:', err);
      });

    return () => {
      active = false;
    };
  }, [qrTargetUrl, darkColor]);

  if (!link) return null;

  const downloadPng = () => {
    if (!pngDataUrl) return;
    const anchor = document.createElement('a');
    anchor.href = pngDataUrl;
    anchor.download = `qr-${link.slug}.png`;
    anchor.click();
  };

  const downloadSvg = () => {
    if (!svgMarkup) return;
    const blob = new Blob([svgMarkup], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = `qr-${link.slug}.svg`;
    anchor.click();
    URL.revokeObjectURL(url);
  };

  const handleCopy = async () => {
    await navigator.clipboard.writeText(shortUrl);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/40 backdrop-blur-[1px] flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="qr-modal-title"
    >
      <div className="bg-white border border-slate-200 rounded-xl w-full max-w-md overflow-hidden">
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200">
          <div className="min-w-0">
            <h2 id="qr-modal-title" className="font-display text-base font-bold text-slate-900 truncate">
              QR Code · {link.title}
            </h2>
            <p className="font-mono text-xs text-slate-500 truncate mt-0.5">{shortUrl}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup QR Code"
            className="w-9 h-9 rounded-lg flex items-center justify-center text-slate-500 hover:text-slate-900 hover:bg-slate-100 cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-6 flex flex-col items-center">
          <div className="p-4 bg-white border border-slate-200 rounded-xl mb-5">
            {pngDataUrl ? (
              <img
                src={pngDataUrl}
                alt={`QR Code untuk ${shortUrl}`}
                className="w-52 h-52 object-contain"
              />
            ) : (
              <div className="w-52 h-52 bg-slate-100 rounded-lg" />
            )}
          </div>

          <div className="w-full flex items-center justify-between mb-5 px-1">
            <span className="text-xs font-medium text-slate-600">Warna QR Code</span>
            <div className="flex items-center gap-2">
              {[
                { label: 'Slate', hex: '#0F172A' },
                { label: 'Cobalt', hex: '#1D4ED8' },
                { label: 'Emerald', hex: '#047857' },
              ].map((preset) => (
                <button
                  key={preset.hex}
                  type="button"
                  onClick={() => setDarkColor(preset.hex)}
                  aria-label={`Pilih warna ${preset.label}`}
                  className={`w-7 h-7 rounded-lg border transition-transform cursor-pointer ${
                    darkColor === preset.hex ? 'border-slate-900 scale-105' : 'border-slate-200'
                  }`}
                  style={{ backgroundColor: preset.hex }}
                />
              ))}
            </div>
          </div>

          <div className="w-full grid grid-cols-2 gap-3 mb-3">
            <button
              type="button"
              onClick={downloadPng}
              className="inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-semibold text-white bg-blue-700 rounded-lg hover:bg-blue-800 transition-colors cursor-pointer whitespace-nowrap"
            >
              <Download className="w-4 h-4" />
              <span>Unduh PNG</span>
            </button>
            <button
              type="button"
              onClick={downloadSvg}
              className="inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 transition-colors cursor-pointer whitespace-nowrap"
            >
              <Download className="w-4 h-4" />
              <span>Unduh SVG</span>
            </button>
          </div>

          <button
            type="button"
            onClick={handleCopy}
            className="w-full inline-flex items-center justify-center gap-2 px-4 py-2 text-xs font-medium text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded-lg transition-colors cursor-pointer"
          >
            {copied ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
            <span>{copied ? 'URL Pendek Disalin' : 'Salin URL Pendek'}</span>
          </button>
        </div>
      </div>
    </div>
  );
};
