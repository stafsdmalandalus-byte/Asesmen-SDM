import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  Check,
  Copy,
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
  ShieldCheck,
  User,
  X,
} from 'lucide-react';
import { generateToken } from '../services/gasApi';
import type { MasterTest, PegawaiItem } from '../types';

interface AdminPanelModalProps {
  isOpen: boolean;
  onClose: () => void;
  masterTests: MasterTest[];
  pegawaiList: PegawaiItem[];
  defaultAdminName?: string;
}

const FALLBACK_TESTS: Pick<MasterTest, 'id' | 'nama'>[] = [
  { id: 'T01', nama: 'Aqidah & Akhlaq' },
  { id: 'T02', nama: 'Tes Analogi Verbal' },
  { id: 'T03', nama: 'Tes Hitung Cepat' },
  { id: 'T04', nama: 'Tes Ketelitian' },
  { id: 'T05', nama: 'Tes Kepribadian' },
  { id: 'T06', nama: 'Cek Kepribadian' },
];

export const AdminPanelModal: React.FC<AdminPanelModalProps> = ({
  isOpen,
  onClose,
  masterTests,
  pegawaiList,
  defaultAdminName = '',
}) => {
  const testOptions = useMemo(() => {
    if (masterTests.length === 0) return FALLBACK_TESTS;
    const calonTests = masterTests.filter((t) => {
      const target = t.target.trim().toLowerCase();
      return target === '' || target === 'semua' || target.includes('calon');
    });
    return calonTests.length > 0 ? calonTests : masterTests;
  }, [masterTests]);

  const sdmStaff = useMemo(
    () =>
      pegawaiList.filter((p) => p.unit.trim().toUpperCase() === 'SDM'),
    [pegawaiList]
  );

  const [selectedAdmin, setSelectedAdmin] = useState(defaultAdminName);
  const [pin, setPin] = useState('');
  const [showPin, setShowPin] = useState(false);
  const [namaCalon, setNamaCalon] = useState('');
  const [posisi, setPosisi] = useState('');
  const [selectedTests, setSelectedTests] = useState<string[]>(() =>
    testOptions.map((t) => t.id)
  );
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [generatedToken, setGeneratedToken] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    setSelectedTests(testOptions.map((t) => t.id));
  }, [testOptions]);

  useEffect(() => {
    if (defaultAdminName) {
      setSelectedAdmin(defaultAdminName);
    }
  }, [defaultAdminName]);

  if (!isOpen) return null;

  const toggleTest = (id: string) => {
    setSelectedTests((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  const selectAllTests = () => {
    setSelectedTests(testOptions.map((t) => t.id));
  };

  const clearAllTests = () => {
    setSelectedTests([]);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);

    if (!pin.trim()) {
      setErrorMsg('Masukkan PIN / Password Admin SDM terlebih dahulu.');
      return;
    }
    if (!namaCalon.trim()) {
      setErrorMsg('Nama calon pegawai wajib diisi.');
      return;
    }
    if (!posisi.trim()) {
      setErrorMsg('Posisi yang dilamar wajib diisi.');
      return;
    }
    if (selectedTests.length === 0) {
      setErrorMsg('Pilih minimal satu tes untuk ditugaskan.');
      return;
    }

    const orderedIds = testOptions
      .map((t) => t.id)
      .filter((id) => selectedTests.includes(id));

    setIsSubmitting(true);
    try {
      const result = await generateToken({
        pin: pin.trim(),
        nama_admin: selectedAdmin,
        nama_calon: namaCalon.trim(),
        posisi: posisi.trim(),
        tes_ditugaskan: orderedIds,
      });
      setGeneratedToken(result.token);
      setCopied(false);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal membuat token.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleCopyToken = async () => {
    if (!generatedToken) return;
    try {
      if (navigator.clipboard && window.isSecureContext) {
        await navigator.clipboard.writeText(generatedToken);
      } else {
        const textarea = document.createElement('textarea');
        textarea.value = generatedToken;
        textarea.style.position = 'fixed';
        textarea.style.opacity = '0';
        document.body.appendChild(textarea);
        textarea.focus();
        textarea.select();
        document.execCommand('copy');
        document.body.removeChild(textarea);
      }
      setCopied(true);
      setTimeout(() => setCopied(false), 2500);
    } catch {
      setErrorMsg('Gagal menyalin otomatis. Silakan salin kode token secara manual.');
    }
  };

  const handleResetForNext = () => {
    setNamaCalon('');
    setPosisi('');
    setSelectedTests(testOptions.map((t) => t.id));
    setGeneratedToken(null);
    setErrorMsg(null);
    setCopied(false);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-900/55 backdrop-blur-xs p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="admin-modal-title"
    >
      <div className="w-full max-w-lg rounded-t-2xl sm:rounded-2xl bg-white border border-slate-200 shadow-2xl overflow-hidden flex flex-col max-h-[92dvh]">
        {/* Mobile Drag Indicator */}
        <div className="sm:hidden flex justify-center pt-2.5 pb-1 bg-slate-50/70">
          <span className="h-1 w-10 rounded-full bg-slate-300" aria-hidden="true" />
        </div>

        {/* Header */}
        <div className="flex items-center justify-between px-5 sm:px-6 py-4 border-b border-slate-200 bg-slate-50/70 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-700 text-white shrink-0">
              <ShieldCheck className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <h2
                id="admin-modal-title"
                className="text-base font-bold text-slate-900 leading-tight truncate"
              >
                Panel Admin SDM
              </h2>
              <p className="text-xs text-slate-500 truncate">
                Generator Token Tes Calon Pegawai
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="h-10 w-10 flex items-center justify-center rounded-xl text-slate-500 hover:bg-slate-200/60 hover:text-slate-800 transition-colors shrink-0"
            aria-label="Tutup panel admin"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Body */}
        <div className="overflow-y-auto p-5 sm:p-6 pb-safe">
          {generatedToken ? (
            <div className="space-y-5">
              <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-5 text-center space-y-3.5">
                <p className="text-xs font-medium text-emerald-800">
                  Token berhasil dibuat untuk <strong>{namaCalon}</strong> ({posisi})
                </p>
                <div className="rounded-xl bg-white border border-emerald-200 px-4 py-3.5 font-mono text-2xl sm:text-3xl font-bold tracking-wider text-slate-900 select-all">
                  {generatedToken}
                </div>
                <p className="text-xs text-slate-600">
                  Tes ditugaskan:{' '}
                  <span className="font-mono font-semibold text-slate-800">
                    {selectedTests.join(', ')}
                  </span>
                </p>
                <div className="pt-1 flex flex-col sm:flex-row items-stretch sm:items-center justify-center gap-2.5">
                  <button
                    type="button"
                    onClick={handleCopyToken}
                    className="min-h-[46px] inline-flex items-center justify-center gap-2 rounded-xl bg-emerald-700 px-5 py-2.5 text-sm font-semibold text-white hover:bg-emerald-800 active:scale-[0.99] transition-all whitespace-nowrap"
                  >
                    {copied ? (
                      <>
                        <Check className="h-4 w-4" />
                        Token Tersalin
                      </>
                    ) : (
                      <>
                        <Copy className="h-4 w-4" />
                        Salin Token
                      </>
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={handleResetForNext}
                    className="min-h-[46px] inline-flex items-center justify-center rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-sm font-medium text-slate-700 hover:bg-slate-50 transition-colors whitespace-nowrap"
                  >
                    Buat Token Lain
                  </button>
                </div>
              </div>
            </div>
          ) : (
            <form onSubmit={handleSubmit} className="space-y-4">
              {errorMsg && (
                <div className="flex items-start gap-2.5 rounded-xl border border-red-200 bg-red-50 px-3.5 py-3 text-sm text-red-700">
                  <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
                  <span>{errorMsg}</span>
                </div>
              )}

              {/* Akun Admin Unit SDM & PIN */}
              <div className="space-y-4">
                <div>
                  <label
                    htmlFor="admin-sdm-name"
                    className="block text-sm font-medium text-slate-700 mb-1.5"
                  >
                    Admin Unit SDM
                  </label>
                  <div className="relative">
                    <User className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
                    <select
                      id="admin-sdm-name"
                      value={selectedAdmin}
                      onChange={(e) => setSelectedAdmin(e.target.value)}
                      className="w-full min-h-[46px] rounded-xl border border-slate-300 bg-white pl-10 pr-3.5 py-2.5 text-base sm:text-sm text-slate-900 focus:border-emerald-600 focus:outline-none focus:ring-2 focus:ring-emerald-600/20"
                    >
                      <option value="">
                        Semua Staf Unit SDM ({sdmStaff.length} pegawai)
                      </option>
                      {sdmStaff.map((staff) => (
                        <option key={staff.nama} value={staff.nama}>
                          {staff.nama}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div>
                  <label
                    htmlFor="admin-pin"
                    className="block text-sm font-medium text-slate-700 mb-1.5"
                  >
                    PIN / Password Admin SDM
                  </label>
                  <div className="relative">
                    <KeyRound className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
                    <input
                      id="admin-pin"
                      type={showPin ? 'text' : 'password'}
                      value={pin}
                      onChange={(e) => setPin(e.target.value)}
                      placeholder="Masukkan password pegawai unit SDM"
                      autoComplete="off"
                      className="w-full min-h-[46px] rounded-xl border border-slate-300 bg-white pl-10 pr-11 py-2.5 text-base sm:text-sm text-slate-900 placeholder:text-slate-400 focus:border-emerald-600 focus:outline-none focus:ring-2 focus:ring-emerald-600/20"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPin((v) => !v)}
                      className="absolute right-1.5 top-1/2 -translate-y-1/2 h-9 w-9 flex items-center justify-center rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-600"
                      aria-label={showPin ? 'Sembunyikan PIN' : 'Tampilkan PIN'}
                    >
                      {showPin ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                    </button>
                  </div>
                  <p className="mt-1.5 text-xs text-slate-500">
                    PIN diambil dari password pegawai yang terdaftar pada unit <strong>SDM</strong>.
                  </p>
                </div>
              </div>

              {/* Nama & Posisi */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label
                    htmlFor="admin-nama-calon"
                    className="block text-sm font-medium text-slate-700 mb-1.5"
                  >
                    Nama Calon Pegawai
                  </label>
                  <input
                    id="admin-nama-calon"
                    type="text"
                    value={namaCalon}
                    onChange={(e) => setNamaCalon(e.target.value)}
                    placeholder="Contoh: Ahmad Fauzan"
                    className="w-full min-h-[46px] rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-base sm:text-sm text-slate-900 placeholder:text-slate-400 focus:border-emerald-600 focus:outline-none focus:ring-2 focus:ring-emerald-600/20"
                  />
                </div>
                <div>
                  <label
                    htmlFor="admin-posisi"
                    className="block text-sm font-medium text-slate-700 mb-1.5"
                  >
                    Posisi Dilamar
                  </label>
                  <input
                    id="admin-posisi"
                    type="text"
                    value={posisi}
                    onChange={(e) => setPosisi(e.target.value)}
                    placeholder="Contoh: Guru Matematika"
                    className="w-full min-h-[46px] rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-base sm:text-sm text-slate-900 placeholder:text-slate-400 focus:border-emerald-600 focus:outline-none focus:ring-2 focus:ring-emerald-600/20"
                  />
                </div>
              </div>

              {/* Pilih Tes */}
              <div>
                <div className="flex items-center justify-between gap-2 mb-2">
                  <span className="text-sm font-medium text-slate-700 tabular-nums">
                    Pilih Tes Ditugaskan ({selectedTests.length}/{testOptions.length})
                  </span>
                  <div className="flex items-center gap-3 text-xs font-semibold">
                    <button
                      type="button"
                      onClick={selectAllTests}
                      className="text-emerald-700 hover:text-emerald-800 hover:underline py-1"
                    >
                      Pilih Semua
                    </button>
                    <span className="text-slate-300">/</span>
                    <button
                      type="button"
                      onClick={clearAllTests}
                      className="text-slate-500 hover:text-slate-700 hover:underline py-1"
                    >
                      Bersihkan
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  {testOptions.map((test) => {
                    const checked = selectedTests.includes(test.id);
                    return (
                      <label
                        key={test.id}
                        className={`min-h-[52px] flex items-center gap-3 rounded-xl border p-3 cursor-pointer transition-colors ${
                          checked
                            ? 'border-emerald-600 bg-emerald-50/70'
                            : 'border-slate-200 bg-white hover:bg-slate-50'
                        }`}
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleTest(test.id)}
                          className="h-4 w-4 rounded border-slate-300 text-emerald-700 focus:ring-emerald-600 accent-emerald-700 shrink-0"
                        />
                        <div className="min-w-0 leading-snug">
                          <span className="block font-mono text-xs font-semibold text-emerald-800">
                            {test.id}
                          </span>
                          <span className="block text-xs font-medium text-slate-800 truncate">
                            {test.nama}
                          </span>
                        </div>
                      </label>
                    );
                  })}
                </div>
              </div>

              {/* Actions */}
              <div className="pt-3 flex flex-col-reverse sm:flex-row items-stretch sm:items-center justify-end gap-2.5 border-t border-slate-100">
                <button
                  type="button"
                  onClick={onClose}
                  className="min-h-[46px] rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-sm font-medium text-slate-700 hover:bg-slate-50 transition-colors"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={isSubmitting}
                  className="min-h-[46px] inline-flex items-center justify-center gap-2 rounded-xl bg-emerald-700 px-5 py-2.5 text-sm font-semibold text-white hover:bg-emerald-800 active:scale-[0.99] disabled:opacity-60 disabled:cursor-not-allowed transition-all whitespace-nowrap"
                >
                  {isSubmitting && <Loader2 className="h-4 w-4 animate-spin" />}
                  {isSubmitting ? 'Membuat Token...' : 'Generate Token'}
                </button>
              </div>
            </form>
          )}
        </div>
      </div>
    </div>
  );
};
