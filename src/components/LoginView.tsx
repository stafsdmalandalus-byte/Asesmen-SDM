import React, { useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Camera,
  CheckCircle2,
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
  Maximize2,
  RefreshCw,
  Search,
  ShieldAlert,
  ShieldCheck,
  User,
  X,
} from 'lucide-react';
import { loginCalon, loginPegawai } from '../services/gasApi';
import type { MasterTest, PegawaiItem, UserSession } from '../types';

interface LoginViewProps {
  pegawaiList: PegawaiItem[];
  masterTests: MasterTest[];
  isLoadingData: boolean;
  loadError: string | null;
  onRetryLoad: () => void;
  onLoginSuccess: (session: UserSession, verifiedSecret?: string) => void;
}

type LoginTab = 'pegawai' | 'calon';

export const LoginView: React.FC<LoginViewProps> = ({
  pegawaiList,
  masterTests,
  isLoadingData,
  loadError,
  onRetryLoad,
  onLoginSuccess,
}) => {
  const [activeTab, setActiveTab] = useState<LoginTab>('pegawai');

  // Pegawai state
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedPegawai, setSelectedPegawai] = useState<PegawaiItem | null>(null);
  const [isDropdownOpen, setIsDropdownOpen] = useState(false);
  const [highlightIndex, setHighlightIndex] = useState(0);
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);

  // Calon Pegawai state
  const [tokenInput, setTokenInput] = useState('');

  // Form status
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const searchInputRef = useRef<HTMLInputElement>(null);

  const trimmedQuery = searchQuery.trim();
  const shouldShowSuggestions = trimmedQuery.length >= 3 && !selectedPegawai;

  const filteredPegawai = useMemo(() => {
    if (trimmedQuery.length < 3) return [];
    const lower = trimmedQuery.toLowerCase();
    return pegawaiList
      .filter(
        (p) =>
          p.nama.toLowerCase().includes(lower) ||
          p.unit.toLowerCase().includes(lower)
      )
      .slice(0, 10);
  }, [pegawaiList, trimmedQuery]);

  const handleSelectPegawai = (item: PegawaiItem) => {
    setSelectedPegawai(item);
    setSearchQuery(item.nama);
    setIsDropdownOpen(false);
    setHighlightIndex(0);
    setErrorMsg(null);
  };

  const handleClearPegawai = () => {
    setSelectedPegawai(null);
    setSearchQuery('');
    setIsDropdownOpen(false);
    setErrorMsg(null);
    searchInputRef.current?.focus();
  };

  const handleSearchKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (!shouldShowSuggestions || !isDropdownOpen || filteredPegawai.length === 0) {
      return;
    }

    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setHighlightIndex((prev) => (prev + 1) % filteredPegawai.length);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setHighlightIndex((prev) =>
        prev === 0 ? filteredPegawai.length - 1 : prev - 1
      );
    } else if (e.key === 'Enter') {
      e.preventDefault();
      const target = filteredPegawai[highlightIndex];
      if (target) {
        handleSelectPegawai(target);
      }
    } else if (e.key === 'Escape') {
      setIsDropdownOpen(false);
    }
  };

  const handlePegawaiSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);

    const exactMatch =
      selectedPegawai ||
      pegawaiList.find(
        (p) => p.nama.toLowerCase() === searchQuery.trim().toLowerCase()
      );

    if (!exactMatch) {
      setErrorMsg(
        'Pilih nama pegawai dari daftar saran terlebih dahulu (ketik minimal 3 huruf).'
      );
      return;
    }

    if (!password.trim()) {
      setErrorMsg('Password pegawai wajib diisi.');
      return;
    }

    setIsSubmitting(true);
    try {
      const session = await loginPegawai(
        exactMatch.nama,
        password,
        exactMatch.unit
      );
      onLoginSuccess(session, password);
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Gagal masuk ke akun pegawai.'
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleCalonSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);

    if (!tokenInput.trim()) {
      setErrorMsg('Masukkan token ujian yang diberikan oleh Admin SDM.');
      return;
    }

    setIsSubmitting(true);
    try {
      const session = await loginCalon(tokenInput.trim());
      onLoginSuccess(session);
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Token tidak valid atau gagal diverifikasi.'
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  const switchTab = (tab: LoginTab) => {
    setActiveTab(tab);
    setErrorMsg(null);
  };

  return (
    <div className="min-h-dvh bg-slate-100/70 flex flex-col justify-between">
      {/* Main Content */}
      <main className="flex-1 flex items-center justify-center px-3 py-5 sm:px-6 sm:py-10 lg:px-8">
        <div className="w-full max-w-5xl grid grid-cols-1 lg:grid-cols-12 rounded-2xl border border-slate-200/90 bg-white shadow-sm overflow-hidden">
          {/* Left / Top Institutional Panel */}
          <section className="lg:col-span-5 bg-gradient-to-b from-emerald-900 to-emerald-950 text-white p-6 sm:p-8 lg:p-10 flex flex-col justify-between gap-6 lg:gap-8">
            <div className="space-y-5 lg:space-y-6">
              <div className="inline-flex items-start gap-2.5 text-emerald-200 text-xs sm:text-sm font-medium leading-snug">
                <ShieldCheck className="h-5 w-5 shrink-0 mt-0.5 text-emerald-300" />
                <span>Divisi SDM &amp; Penjaminan Mutu Yayasan Darul Iman Wattaqwa</span>
              </div>

              <div className="space-y-2">
                <h1 className="text-xl sm:text-2xl lg:text-[28px] font-bold tracking-tight leading-snug text-balance">
                  Portal Asesmen SDM Yayasan Darul Iman Wattaqwa
                </h1>
              </div>

              {/* Desktop & Tablet Rules (hidden on compact mobile top so login form stays above the fold) */}
              <div className="hidden lg:block pt-5 border-t border-emerald-800/80 space-y-4">
                <h2 className="text-xs font-semibold tracking-wide text-emerald-200">
                  Ketentuan Pelaksanaan Tes
                </h2>
                <ul className="space-y-3.5 text-sm text-emerald-50/90 leading-relaxed">
                  <li className="flex items-start gap-3">
                    <Camera className="h-4 w-4 text-emerald-300 shrink-0 mt-0.5" />
                    <span>
                      Kamera perangkat wajib aktif selama pengerjaan untuk dokumentasi kehadiran.
                    </span>
                  </li>
                  <li className="flex items-start gap-3">
                    <Maximize2 className="h-4 w-4 text-emerald-300 shrink-0 mt-0.5" />
                    <span>
                      Ruang tes berjalan dalam mode layar penuh (fullscreen) secara otomatis.
                    </span>
                  </li>
                  <li className="flex items-start gap-3">
                    <ShieldAlert className="h-4 w-4 text-emerald-300 shrink-0 mt-0.5" />
                    <span>
                      Pindah tab atau keluar layar penuh tercatat sebagai pelanggaran (batas 3 kali kunci pengawas).
                    </span>
                  </li>
                </ul>
              </div>
            </div>

            <div className="hidden lg:flex pt-4 border-t border-emerald-800/80 text-xs text-emerald-200/80 items-center justify-between gap-2">
              <span>Yayasan Darul Iman Wattaqwa</span>
              <span className="font-mono tabular-nums">
                {masterTests.length > 0 ? `${masterTests.length} Modul Tes` : 'Asesmen Daring'}
              </span>
            </div>
          </section>

          {/* Right / Main Form Panel */}
          <section className="lg:col-span-7 p-6 sm:p-8 lg:p-10 flex flex-col justify-center">
            <div className="max-w-md w-full mx-auto space-y-6">
              <div className="space-y-1">
                <h2 className="text-lg sm:text-xl font-bold text-slate-900">
                  Masuk ke Portal Tes
                </h2>
                <p className="text-sm text-slate-600">
                  Pilih kategori peserta sesuai status Anda untuk memulai asesmen.
                </p>
              </div>

              {/* 2 Tabs */}
              <div
                className="grid grid-cols-2 gap-1 rounded-xl bg-slate-100 p-1"
                role="tablist"
                aria-label="Pilih tipe peserta"
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={activeTab === 'pegawai'}
                  onClick={() => switchTab('pegawai')}
                  className={`min-h-[44px] rounded-lg py-2 px-3 text-sm font-semibold transition-all whitespace-nowrap ${
                    activeTab === 'pegawai'
                      ? 'bg-white text-emerald-800 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Pegawai
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={activeTab === 'calon'}
                  onClick={() => switchTab('calon')}
                  className={`min-h-[44px] rounded-lg py-2 px-3 text-sm font-semibold transition-all whitespace-nowrap ${
                    activeTab === 'calon'
                      ? 'bg-white text-emerald-800 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Calon Pegawai
                </button>
              </div>

              {/* Data Load Error Banner */}
              {loadError && (
                <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3 rounded-xl border border-amber-200 bg-amber-50 p-3.5 text-sm text-amber-900">
                  <div className="flex items-start gap-2.5">
                    <AlertCircle className="h-4 w-4 text-amber-600 shrink-0 mt-0.5" />
                    <span>{loadError}</span>
                  </div>
                  <button
                    type="button"
                    onClick={onRetryLoad}
                    className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-white px-3 py-2 text-xs font-semibold text-amber-800 border border-amber-300 hover:bg-amber-100 shrink-0 whitespace-nowrap"
                  >
                    <RefreshCw className="h-3.5 w-3.5" />
                    Muat Ulang
                  </button>
                </div>
              )}

              {/* Form Error Banner */}
              {errorMsg && (
                <div className="flex items-start gap-2.5 rounded-xl border border-red-200 bg-red-50 px-3.5 py-3 text-sm text-red-700">
                  <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
                  <span>{errorMsg}</span>
                </div>
              )}

              {/* Tab 1: Pegawai */}
              {activeTab === 'pegawai' ? (
                <form onSubmit={handlePegawaiSubmit} className="space-y-4">
                  <div className="relative">
                    <label
                      htmlFor="pegawai-search"
                      className="block text-sm font-medium text-slate-700 mb-1.5"
                    >
                      Nama Pegawai
                    </label>
                    <div className="relative">
                      <Search className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
                      <input
                        ref={searchInputRef}
                        id="pegawai-search"
                        type="text"
                        value={searchQuery}
                        disabled={isLoadingData}
                        onChange={(e) => {
                          setSearchQuery(e.target.value);
                          setSelectedPegawai(null);
                          setIsDropdownOpen(true);
                          setHighlightIndex(0);
                          setErrorMsg(null);
                        }}
                        onFocus={() => {
                          if (!selectedPegawai && searchQuery.trim().length >= 3) {
                            setIsDropdownOpen(true);
                          }
                        }}
                        onBlur={() => {
                          setTimeout(() => setIsDropdownOpen(false), 180);
                        }}
                        onKeyDown={handleSearchKeyDown}
                        placeholder={
                          isLoadingData
                            ? 'Memuat daftar pegawai...'
                            : 'Ketik minimal 3 huruf nama Anda...'
                        }
                        autoComplete="off"
                        className="w-full min-h-[46px] rounded-xl border border-slate-300 bg-white pl-10 pr-11 py-2.5 text-base sm:text-sm text-slate-900 placeholder:text-slate-400 focus:border-emerald-600 focus:outline-none focus:ring-2 focus:ring-emerald-600/20 disabled:bg-slate-100 disabled:text-slate-500"
                      />
                      {isLoadingData ? (
                        <Loader2 className="absolute right-3.5 top-1/2 -translate-y-1/2 h-4 w-4 animate-spin text-emerald-700" />
                      ) : selectedPegawai ? (
                        <button
                          type="button"
                          onClick={handleClearPegawai}
                          className="absolute right-1.5 top-1/2 -translate-y-1/2 h-9 w-9 flex items-center justify-center rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                          aria-label="Hapus pilihan nama"
                        >
                          <X className="h-4 w-4" />
                        </button>
                      ) : null}
                    </div>

                    {/* Selected Confirmation Line */}
                    {selectedPegawai ? (
                      <p className="mt-1.5 flex items-center gap-1.5 text-xs text-emerald-700 font-medium">
                        <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                        <span className="truncate">
                          Terpilih: {selectedPegawai.nama}
                          {selectedPegawai.unit ? ` · ${selectedPegawai.unit}` : ''}
                        </span>
                      </p>
                    ) : (
                      <p className="mt-1.5 text-xs text-slate-500">
                        {trimmedQuery.length > 0 && trimmedQuery.length < 3
                          ? `Ketik ${3 - trimmedQuery.length} huruf lagi untuk menampilkan saran nama.`
                          : pegawaiList.length > 0
                            ? `${pegawaiList.length} data pegawai siap dicari.`
                            : 'Ketik minimal 3 huruf untuk mencari nama pegawai.'}
                      </p>
                    )}

                    {/* Autocomplete Dropdown */}
                    {shouldShowSuggestions && isDropdownOpen && (
                      <div
                        className="absolute z-20 mt-1.5 w-full rounded-xl border border-slate-200 bg-white shadow-lg max-h-64 overflow-y-auto"
                        role="listbox"
                      >
                        {filteredPegawai.length > 0 ? (
                          filteredPegawai.map((item, idx) => (
                            <button
                              key={`${item.nama}-${item.unit}-${idx}`}
                              type="button"
                              role="option"
                              aria-selected={idx === highlightIndex}
                              onMouseDown={(e) => {
                                e.preventDefault();
                                handleSelectPegawai(item);
                              }}
                              onMouseEnter={() => setHighlightIndex(idx)}
                              className={`w-full min-h-[48px] text-left px-3.5 py-2.5 flex items-center justify-between gap-3 border-b border-slate-100 last:border-b-0 transition-colors ${
                                idx === highlightIndex
                                  ? 'bg-emerald-50 text-emerald-950'
                                  : 'text-slate-800 hover:bg-slate-50'
                              }`}
                            >
                              <span className="flex items-center gap-2.5 min-w-0">
                                <User className="h-4 w-4 text-slate-400 shrink-0" />
                                <span className="text-sm font-medium truncate">
                                  {item.nama}
                                </span>
                              </span>
                              {item.unit && (
                                <span className="text-xs text-slate-500 shrink-0">
                                  {item.unit}
                                </span>
                              )}
                            </button>
                          ))
                        ) : (
                          <div className="px-4 py-3.5 text-sm text-slate-500">
                            Nama &ldquo;{trimmedQuery}&rdquo; tidak ditemukan dalam daftar pegawai.
                          </div>
                        )}
                      </div>
                    )}
                  </div>

                  {/* Password Input */}
                  <div>
                    <label
                      htmlFor="pegawai-password"
                      className="block text-sm font-medium text-slate-700 mb-1.5"
                    >
                      Password
                    </label>
                    <div className="relative">
                      <KeyRound className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
                      <input
                        id="pegawai-password"
                        type={showPassword ? 'text' : 'password'}
                        value={password}
                        onChange={(e) => {
                          setPassword(e.target.value);
                          setErrorMsg(null);
                        }}
                        placeholder="Masukkan password Anda"
                        autoComplete="current-password"
                        className="w-full min-h-[46px] rounded-xl border border-slate-300 bg-white pl-10 pr-11 py-2.5 text-base sm:text-sm text-slate-900 placeholder:text-slate-400 focus:border-emerald-600 focus:outline-none focus:ring-2 focus:ring-emerald-600/20"
                      />
                      <button
                        type="button"
                        onClick={() => setShowPassword((v) => !v)}
                        className="absolute right-1.5 top-1/2 -translate-y-1/2 h-9 w-9 flex items-center justify-center rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-600"
                        aria-label={
                          showPassword ? 'Sembunyikan password' : 'Tampilkan password'
                        }
                      >
                        {showPassword ? (
                          <EyeOff className="h-4 w-4" />
                        ) : (
                          <Eye className="h-4 w-4" />
                        )}
                      </button>
                    </div>
                  </div>

                  <button
                    type="submit"
                    disabled={isSubmitting || isLoadingData}
                    className="w-full min-h-[48px] inline-flex items-center justify-center gap-2 rounded-xl bg-emerald-700 px-5 py-3 text-sm font-semibold text-white hover:bg-emerald-800 active:scale-[0.99] focus:outline-none focus:ring-2 focus:ring-emerald-600 focus:ring-offset-2 disabled:opacity-60 disabled:cursor-not-allowed transition-all"
                  >
                    {isSubmitting && <Loader2 className="h-4 w-4 animate-spin" />}
                    {isSubmitting ? 'Memverifikasi Akun...' : 'Masuk Sebagai Pegawai'}
                  </button>
                </form>
              ) : (
                /* Tab 2: Calon Pegawai */
                <form onSubmit={handleCalonSubmit} className="space-y-4">
                  <div>
                    <label
                      htmlFor="calon-token"
                      className="block text-sm font-medium text-slate-700 mb-1.5"
                    >
                      Token dari Admin SDM
                    </label>
                    <div className="relative">
                      <KeyRound className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
                      <input
                        id="calon-token"
                        type="text"
                        value={tokenInput}
                        onChange={(e) => {
                          setTokenInput(e.target.value);
                          setErrorMsg(null);
                        }}
                        placeholder="Masukkan kode token ujian"
                        autoComplete="off"
                        className="w-full min-h-[46px] rounded-xl border border-slate-300 bg-white pl-10 pr-4 py-2.5 font-mono text-base sm:text-sm tracking-wider text-slate-900 placeholder:font-sans placeholder:tracking-normal placeholder:text-slate-400 focus:border-emerald-600 focus:outline-none focus:ring-2 focus:ring-emerald-600/20"
                      />
                    </div>
                    <p className="mt-1.5 text-xs text-slate-500">
                      Gunakan token khusus yang diterbitkan oleh Admin SDM sesuai jadwal tes Anda.
                    </p>
                  </div>

                  <button
                    type="submit"
                    disabled={isSubmitting}
                    className="w-full min-h-[48px] inline-flex items-center justify-center gap-2 rounded-xl bg-emerald-700 px-5 py-3 text-sm font-semibold text-white hover:bg-emerald-800 active:scale-[0.99] focus:outline-none focus:ring-2 focus:ring-emerald-600 focus:ring-offset-2 disabled:opacity-60 disabled:cursor-not-allowed transition-all"
                  >
                    {isSubmitting && <Loader2 className="h-4 w-4 animate-spin" />}
                    {isSubmitting ? 'Memverifikasi Token...' : 'Masuk dengan Token'}
                  </button>
                </form>
              )}

              {/* Mobile & Tablet Ketentuan Summary (below form so login stays above the fold on HP) */}
              <div className="lg:hidden pt-5 border-t border-slate-200 space-y-3">
                <h3 className="text-xs font-semibold text-slate-700">
                  Ketentuan Pelaksanaan Tes
                </h3>
                <ul className="space-y-2.5 text-xs text-slate-600 leading-relaxed">
                  <li className="flex items-start gap-2.5">
                    <Camera className="h-4 w-4 text-emerald-700 shrink-0 mt-0.5" />
                    <span>Kamera wajib aktif selama tes untuk dokumentasi kehadiran.</span>
                  </li>
                  <li className="flex items-start gap-2.5">
                    <Maximize2 className="h-4 w-4 text-emerald-700 shrink-0 mt-0.5" />
                    <span>Ruang tes berjalan dalam mode layar penuh (fullscreen).</span>
                  </li>
                  <li className="flex items-start gap-2.5">
                    <ShieldAlert className="h-4 w-4 text-amber-600 shrink-0 mt-0.5" />
                    <span>Pindah tab atau keluar layar penuh 3 kali akan mengunci soal (butuh PIN Pengawas).</span>
                  </li>
                </ul>
              </div>
            </div>
          </section>
        </div>
      </main>
    </div>
  );
};
