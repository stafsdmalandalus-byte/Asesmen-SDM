import React, { useMemo, useState } from 'react';
import { Check, Copy, KeyRound, LockOpen, RotateCcw, X } from 'lucide-react';
import {
  deriveUniqueUnlockPin,
  formatChallengeCode,
  normalizeDigits,
} from '../services/proctorUnlock';

interface UnlockPinModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export const UnlockPinModal: React.FC<UnlockPinModalProps> = ({
  isOpen,
  onClose,
}) => {
  const [challengeInput, setChallengeInput] = useState('');
  const [copied, setCopied] = useState(false);

  const cleanDigits = useMemo(
    () => normalizeDigits(challengeInput).slice(0, 6),
    [challengeInput]
  );

  const generatedPin = useMemo(
    () => (cleanDigits.length === 6 ? deriveUniqueUnlockPin(cleanDigits) : ''),
    [cleanDigits]
  );

  if (!isOpen) return null;

  const handleCopyPin = async () => {
    if (!generatedPin) return;
    try {
      if (navigator.clipboard && window.isSecureContext) {
        await navigator.clipboard.writeText(generatedPin);
      } else {
        const textarea = document.createElement('textarea');
        textarea.value = generatedPin;
        textarea.style.position = 'fixed';
        textarea.style.opacity = '0';
        document.body.appendChild(textarea);
        textarea.focus();
        textarea.select();
        document.execCommand('copy');
        document.body.removeChild(textarea);
      }
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2200);
    } catch {
      // Abaikan jika browser menolak clipboard
    }
  };

  const handleReset = () => {
    setChallengeInput('');
    setCopied(false);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-900/55 backdrop-blur-xs p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="unlock-pin-modal-title"
    >
      <div className="w-full max-w-md rounded-t-2xl sm:rounded-2xl bg-white border border-slate-200 shadow-2xl overflow-hidden flex flex-col max-h-[92dvh]">
        <div className="sm:hidden flex justify-center pt-2.5 pb-1 bg-slate-50/70">
          <span className="h-1 w-10 rounded-full bg-slate-300" aria-hidden="true" />
        </div>

        {/* Header */}
        <div className="flex items-center justify-between px-5 sm:px-6 py-4 border-b border-slate-200 bg-slate-50/70 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-700 text-white shrink-0">
              <LockOpen className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <h2
                id="unlock-pin-modal-title"
                className="text-base font-bold text-slate-900 leading-tight truncate"
              >
                PIN Buka Kunci Unik
              </h2>
              <p className="text-xs text-slate-500 truncate">
                Khusus Pengawas &amp; Admin Unit SDM
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="h-10 w-10 flex items-center justify-center rounded-xl text-slate-500 hover:bg-slate-200/60 hover:text-slate-800 transition-colors shrink-0"
            aria-label="Tutup generator PIN buka kunci"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Body */}
        <div className="overflow-y-auto p-5 sm:p-6 pb-safe space-y-5">
          <p className="text-sm text-slate-600 leading-relaxed">
            Masukkan <strong>6 digit Kode Kunci</strong> yang muncul di layar peserta yang terkunci untuk menerbitkan <strong>PIN Pembuka sekali pakai</strong>.
          </p>

          <div>
            <label
              htmlFor="challenge-code-input"
              className="block text-sm font-medium text-slate-700 mb-1.5"
            >
              Kode Kunci dari Layar Peserta
            </label>
            <div className="relative">
              <KeyRound className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
              <input
                id="challenge-code-input"
                type="text"
                inputMode="numeric"
                value={challengeInput}
                onChange={(e) => {
                  setChallengeInput(formatChallengeCode(e.target.value));
                  setCopied(false);
                }}
                placeholder="Contoh: 482-917"
                autoComplete="off"
                autoFocus
                className="w-full min-h-[48px] rounded-xl border border-slate-300 bg-white pl-10 pr-11 py-2.5 font-mono text-lg font-semibold tracking-widest text-slate-900 placeholder:font-sans placeholder:text-sm placeholder:font-normal placeholder:tracking-normal placeholder:text-slate-400 focus:border-emerald-600 focus:outline-none focus:ring-2 focus:ring-emerald-600/20"
              />
              {challengeInput && (
                <button
                  type="button"
                  onClick={handleReset}
                  className="absolute right-1.5 top-1/2 -translate-y-1/2 h-9 w-9 flex items-center justify-center rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                  aria-label="Bersihkan kode kunci"
                >
                  <RotateCcw className="h-4 w-4" />
                </button>
              )}
            </div>
            <p className="mt-1.5 text-xs text-slate-500 tabular-nums">
              {cleanDigits.length}/6 digit terisi
            </p>
          </div>

          {generatedPin ? (
            <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-5 text-center space-y-3.5">
              <p className="text-xs font-medium text-emerald-800">
                PIN Pembuka Unik untuk Kode Kunci{' '}
                <strong className="font-mono">
                  {formatChallengeCode(cleanDigits)}
                </strong>
              </p>
              <div className="rounded-xl bg-white border border-emerald-200 px-4 py-3.5 font-mono text-3xl font-bold tracking-[0.25em] text-slate-900 select-all tabular-nums">
                {generatedPin}
              </div>
              <p className="text-xs text-slate-600 leading-relaxed">
                PIN ini hanya berlaku 1 kali untuk layar tersebut. Jika peserta terkunci lagi, kode kunci baru akan muncul dan PIN lama otomatis tidak berlaku.
              </p>
              <div className="pt-1 flex flex-col sm:flex-row items-stretch sm:items-center justify-center gap-2.5">
                <button
                  type="button"
                  onClick={handleCopyPin}
                  className="min-h-[44px] inline-flex items-center justify-center gap-2 rounded-xl bg-emerald-700 px-5 py-2.5 text-sm font-semibold text-white hover:bg-emerald-800 active:scale-[0.99] transition-all whitespace-nowrap"
                >
                  {copied ? (
                    <>
                      <Check className="h-4 w-4" />
                      PIN Tersalin
                    </>
                  ) : (
                    <>
                      <Copy className="h-4 w-4" />
                      Salin PIN
                    </>
                  )}
                </button>
                <button
                  type="button"
                  onClick={handleReset}
                  className="min-h-[44px] inline-flex items-center justify-center rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-sm font-medium text-slate-700 hover:bg-slate-50 transition-colors whitespace-nowrap"
                >
                  Kode Lain
                </button>
              </div>
            </div>
          ) : (
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 text-xs text-slate-600 leading-relaxed">
              Setiap kejadian penguncian (pelanggaran ke-3, ke-4, dan seterusnya) menghasilkan <strong>Kode Kunci</strong> yang berbeda-beda sehingga PIN tidak dapat dibagikan antar peserta maupun dipakai ulang.
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
