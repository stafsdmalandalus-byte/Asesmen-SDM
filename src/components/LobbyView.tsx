import React, { useMemo, useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  BarChart3,
  Camera,
  CheckCircle2,
  Clock,
  CloudUpload,
  FileText,
  Loader2,
  LockOpen,
  LogOut,
  Maximize2,
  RefreshCw,
  ScanFace,
  ShieldAlert,
  ShieldCheck,
  X,
} from 'lucide-react';
import type { MasterTest, PegawaiItem, UserSession } from '../types';
import { AdminPanelModal } from './AdminPanelModal';
import { UnlockPinModal } from './UnlockPinModal';

interface LobbyViewProps {
  session: UserSession;
  masterTests: MasterTest[];
  pegawaiList: PegawaiItem[];
  pendingLogCount?: number;
  onSyncPendingLogs?: () => Promise<void>;
  onOpenAdminDashboard?: () => void;
  onStartExam: (test: MasterTest, stream: MediaStream) => void;
  onRefreshStatus?: () => Promise<void>;
  onLogout: () => void;
}

function filterEligibleTests(
  masterTests: MasterTest[],
  session: UserSession
): MasterTest[] {
  if (session.tipe === 'Calon Pegawai') {
    if (session.tes_ditugaskan.length > 0) {
      const assignedSet = new Set(
        session.tes_ditugaskan.map((code) => code.toUpperCase())
      );
      return masterTests.filter((t) => assignedSet.has(t.id.toUpperCase()));
    }
    return masterTests.filter((t) => {
      const target = t.target.toLowerCase();
      return target === 'semua' || target === '' || target.includes('calon');
    });
  }

  // Pegawai
  if (session.tes_ditugaskan.length > 0) {
    const assignedSet = new Set(
      session.tes_ditugaskan.map((code) => code.toUpperCase())
    );
    return masterTests.filter((t) => assignedSet.has(t.id.toUpperCase()));
  }

  return masterTests.filter((t) => {
    const target = t.target.toLowerCase();
    return (
      target === 'semua' ||
      target === '' ||
      target === 'pegawai' ||
      (target.includes('pegawai') && !target.includes('calon'))
    );
  });
}

export const LobbyView: React.FC<LobbyViewProps> = ({
  session,
  masterTests,
  pegawaiList,
  pendingLogCount = 0,
  onSyncPendingLogs,
  onOpenAdminDashboard,
  onStartExam,
  onRefreshStatus,
  onLogout,
}) => {
  const [selectedTestForPrep, setSelectedTestForPrep] = useState<MasterTest | null>(
    null
  );
  const [isPreparing, setIsPreparing] = useState(false);
  const [prepError, setPrepError] = useState<string | null>(null);
  const [isAdminOpen, setIsAdminOpen] = useState(false);
  const [isUnlockPinOpen, setIsUnlockPinOpen] = useState(false);
  const [isRefreshingStatus, setIsRefreshingStatus] = useState(false);
  const [isSyncingPending, setIsSyncingPending] = useState(false);

  const handleRefresh = async () => {
    if (!onRefreshStatus || isRefreshingStatus) return;
    setIsRefreshingStatus(true);
    try {
      await onRefreshStatus();
    } finally {
      setIsRefreshingStatus(false);
    }
  };

  const handleManualSyncPending = async () => {
    if (!onSyncPendingLogs || isSyncingPending) return;
    setIsSyncingPending(true);
    try {
      await onSyncPendingLogs();
    } finally {
      setIsSyncingPending(false);
    }
  };

  const isSdmAdmin = useMemo(() => {
    if (session.tipe !== 'Pegawai') return false;
    if (session.info.trim().toUpperCase() === 'SDM') return true;
    return pegawaiList.some(
      (p) =>
        p.nama.trim().toLowerCase() === session.nama.trim().toLowerCase() &&
        p.unit.trim().toUpperCase() === 'SDM'
    );
  }, [session, pegawaiList]);

  const eligibleTests = useMemo(
    () => filterEligibleTests(masterTests, session),
    [masterTests, session]
  );

  const completedSet = useMemo(
    () => new Set(session.tes_selesai.map((id) => id.toUpperCase())),
    [session.tes_selesai]
  );

  const pendingTests = useMemo(
    () => eligibleTests.filter((t) => !completedSet.has(t.id.toUpperCase())),
    [eligibleTests, completedSet]
  );

  const completedCount = eligibleTests.length - pendingTests.length;
  const totalCount = eligibleTests.length;
  const progressPercent =
    totalCount > 0 ? Math.round((completedCount / totalCount) * 100) : 0;

  const handleConfirmStart = async () => {
    if (!selectedTestForPrep) return;
    setPrepError(null);

    if (!/^https?:\/\//i.test(selectedTestForPrep.link.trim())) {
      setPrepError(
        'Tautan Google Form untuk tes ini belum berupa URL valid (https://...). Hubungi Admin SDM untuk memastikan link di Master_Tes sudah terbaca.'
      );
      return;
    }

    setIsPreparing(true);

    // 1. Wajib aktifkan kamera terlebih dahulu
    let stream: MediaStream;
    try {
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        throw new Error(
          'Browser Anda tidak mendukung akses kamera. Gunakan Chrome, Edge, atau Safari versi terbaru.'
        );
      }
      stream = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: 'user',
          width: { ideal: 640 },
          height: { ideal: 480 },
        },
        audio: false,
      });
    } catch (err) {
      setIsPreparing(false);
      if (err instanceof DOMException && err.name === 'NotAllowedError') {
        setPrepError(
          'Izin kamera ditolak. Klik ikon kamera/gembok di address bar browser untuk mengizinkan kamera, lalu coba lagi.'
        );
      } else if (err instanceof DOMException && err.name === 'NotFoundError') {
        setPrepError(
          'Kamera tidak ditemukan pada perangkat ini. Pastikan kamera terpasang dan aktif.'
        );
      } else {
        setPrepError(
          err instanceof Error
            ? err.message
            : 'Gagal mengaktifkan kamera. Pastikan kamera tidak sedang digunakan aplikasi lain.'
        );
      }
      return;
    }

    // 2. Masuk mode Fullscreen (dipanggil langsung dari interaksi klik pengguna)
    try {
      const rootEl = document.documentElement;
      if (!document.fullscreenElement && rootEl.requestFullscreen) {
        await rootEl.requestFullscreen();
      }
    } catch {
      // Beberapa browser mobile (iOS Safari) tidak mendukung Fullscreen API;
      // ExamRoomView tetap memantau tab/visibility dan menyediakan tombol layar penuh.
    }

    setIsPreparing(false);
    const testToRun = selectedTestForPrep;
    setSelectedTestForPrep(null);
    onStartExam(testToRun, stream);
  };

  return (
    <div className="min-h-dvh bg-slate-100/70 flex flex-col">
      {/* 3-Zone Sticky Top Bar */}
      <header className="sticky top-0 z-20 bg-white/95 backdrop-blur-md border-b border-slate-200">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 h-14 sm:h-16 flex items-center justify-between gap-4 sm:gap-8">
          {/* Zone 1: Brand wordmark */}
          <span className="text-sm sm:text-base lg:text-lg font-bold tracking-tight text-slate-900 truncate">
            <span className="sm:hidden">Portal Asesmen SDM</span>
            <span className="hidden sm:inline">
              Portal Asesmen SDM Yayasan Darul Iman Wattaqwa
            </span>
          </span>

          {/* Zone 2: Participant metadata (unboxed text on desktop) */}
          <div className="hidden lg:flex items-center gap-2 text-sm text-slate-600 min-w-0 truncate">
            <span className="font-semibold text-slate-900 truncate">
              {session.nama}
            </span>
            <span aria-hidden="true" className="text-slate-300">
              ·
            </span>
            <span className="truncate">{session.info}</span>
            <span aria-hidden="true" className="text-slate-300">
              ·
            </span>
            <span className="shrink-0">{session.tipe}</span>
          </div>

          {/* Zone 3: Single logout action */}
          <button
            type="button"
            onClick={onLogout}
            className="min-h-[40px] inline-flex items-center gap-2 rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-xs sm:text-sm font-medium text-slate-700 hover:bg-slate-100 hover:text-slate-900 transition-colors whitespace-nowrap shrink-0"
          >
            <LogOut className="h-4 w-4" />
            Keluar
          </button>
        </div>
      </header>

      {/* Main Content */}
      <main className="flex-1 max-w-6xl w-full mx-auto px-4 sm:px-6 lg:px-8 py-5 sm:py-8 space-y-6 sm:space-y-8">
        {/* Participant & Progress Summary Card */}
        <section className="rounded-2xl border border-slate-200 bg-white p-5 sm:p-6 lg:p-7 space-y-5 shadow-2xs">
          <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
            <div className="space-y-1.5 min-w-0">
              <p className="text-xs font-medium text-slate-500 flex flex-wrap items-center gap-x-2 gap-y-0.5">
                <span className="lg:hidden font-semibold text-slate-800">
                  {session.nama}
                </span>
                <span className="lg:hidden text-slate-300" aria-hidden="true">
                  ·
                </span>
                <span>{session.tipe}</span>
                <span className="text-slate-300" aria-hidden="true">
                  ·
                </span>
                <span>{session.info}</span>
                {session.token && (
                  <>
                    <span className="text-slate-300" aria-hidden="true">
                      ·
                    </span>
                    <span className="font-mono text-emerald-800 font-semibold">
                      {session.token}
                    </span>
                  </>
                )}
              </p>
              <h1 className="text-xl sm:text-2xl font-bold text-slate-900 tracking-tight">
                Daftar Tes Asesmen
              </h1>
            </div>

            {/* Action Buttons (SDM Panel + Refresh Status) */}
            {(isSdmAdmin || (session.tipe === 'Pegawai' && onRefreshStatus)) && (
              <div className="flex flex-wrap items-center gap-2.5">
                {session.tipe === 'Pegawai' && onRefreshStatus && (
                  <button
                    type="button"
                    disabled={isRefreshingStatus}
                    onClick={handleRefresh}
                    className="flex-1 sm:flex-none min-h-[44px] inline-flex items-center justify-center gap-2 rounded-xl border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-60 transition-colors whitespace-nowrap"
                  >
                    <RefreshCw
                      className={`h-4 w-4 ${isRefreshingStatus ? 'animate-spin' : ''}`}
                    />
                    {isRefreshingStatus ? 'Menyegarkan...' : 'Segarkan Status'}
                  </button>
                )}

                {isSdmAdmin && onOpenAdminDashboard && (
                  <button
                    type="button"
                    onClick={onOpenAdminDashboard}
                    className="flex-1 sm:flex-none min-h-[44px] inline-flex items-center justify-center gap-2 rounded-xl bg-emerald-700 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-800 active:scale-[0.99] transition-all whitespace-nowrap"
                  >
                    <BarChart3 className="h-4 w-4" />
                    Laporan Admin SDM
                  </button>
                )}

                {isSdmAdmin && (
                  <button
                    type="button"
                    onClick={() => setIsUnlockPinOpen(true)}
                    className="flex-1 sm:flex-none min-h-[44px] inline-flex items-center justify-center gap-2 rounded-xl border border-amber-300 bg-amber-50 px-4 py-2 text-sm font-semibold text-amber-900 hover:bg-amber-100 active:scale-[0.99] transition-all whitespace-nowrap"
                  >
                    <LockOpen className="h-4 w-4" />
                    PIN Buka Kunci
                  </button>
                )}

                {isSdmAdmin && (
                  <button
                    type="button"
                    onClick={() => setIsAdminOpen(true)}
                    className="flex-1 sm:flex-none min-h-[44px] inline-flex items-center justify-center gap-2 rounded-xl border border-emerald-700 bg-white px-4 py-2 text-sm font-semibold text-emerald-800 hover:bg-emerald-50 active:scale-[0.99] transition-all whitespace-nowrap"
                  >
                    <ShieldCheck className="h-4 w-4" />
                    Buat Token Calon
                  </button>
                )}
              </div>
            )}
          </div>

          {/* Progress Bar & Numeric Summary */}
          <div className="space-y-2 pt-1">
            <div className="flex items-baseline justify-between gap-3">
              <p className="text-sm font-semibold text-slate-900 tabular-nums">
                {completedCount} dari {totalCount} Tes Selesai
              </p>
              <p className="font-mono text-xs sm:text-sm font-semibold text-emerald-700 tabular-nums">
                {progressPercent}%
              </p>
            </div>
            <div
              className="w-full h-2.5 rounded-full bg-slate-100 overflow-hidden"
              role="progressbar"
              aria-valuenow={progressPercent}
              aria-valuemin={0}
              aria-valuemax={100}
              aria-label="Progres penyelesaian tes"
            >
              <div
                className="h-full rounded-full bg-emerald-600 transition-all duration-300"
                style={{ width: `${progressPercent}%` }}
              />
            </div>
          </div>

          {totalCount > 0 && completedCount === totalCount && (
            <div className="flex items-start sm:items-center gap-2.5 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm font-medium text-emerald-800">
              <CheckCircle2 className="h-5 w-5 text-emerald-600 shrink-0 mt-0.5 sm:mt-0" />
              <span>
                Seluruh tes yang ditugaskan telah selesai Anda kerjakan. Terima kasih atas partisipasi Anda.
              </span>
            </div>
          )}

          {pendingLogCount > 0 && (
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
              <div className="flex items-start sm:items-center gap-2.5">
                <CloudUpload className="h-5 w-5 text-amber-600 shrink-0 mt-0.5 sm:mt-0" />
                <span>
                  Ada <strong>{pendingLogCount} log pengerjaan</strong> yang tersimpan sementara di perangkat dan menunggu dikirim ke server.
                </span>
              </div>
              {onSyncPendingLogs && (
                <button
                  type="button"
                  disabled={isSyncingPending}
                  onClick={handleManualSyncPending}
                  className="min-h-[40px] inline-flex items-center justify-center gap-1.5 rounded-lg bg-amber-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-amber-700 disabled:opacity-60 transition-colors whitespace-nowrap shrink-0"
                >
                  {isSyncingPending ? (
                    <>
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      Mengirim...
                    </>
                  ) : (
                    'Kirim Sekarang'
                  )}
                </button>
              )}
            </div>
          )}
        </section>

        {/* Test Cards Grid */}
        <section aria-label="Daftar modul tes" className="space-y-4">
          {eligibleTests.length === 0 ? (
            <div className="rounded-2xl border border-slate-200 bg-white p-8 sm:p-12 text-center space-y-2.5">
              <FileText className="h-8 w-8 text-slate-400 mx-auto" />
              <h2 className="text-base font-semibold text-slate-900">
                Belum Ada Tes Tersedia
              </h2>
              <p className="text-sm text-slate-500 max-w-md mx-auto">
                Tidak ada modul tes yang cocok untuk akun Anda saat ini. Silakan hubungi Divisi SDM jika Anda merasa ini keliru.
              </p>
            </div>
          ) : session.tipe === 'Pegawai' ? (
            /* Untuk Pegawai: tampilkan HANYA soal yang belum diujikan */
            <div className="space-y-4">
              <div className="flex items-center justify-between gap-3">
                <h2 className="text-base font-bold text-slate-900">
                  Soal yang Belum Diujikan{' '}
                  <span className="font-mono text-emerald-700 tabular-nums">
                    ({pendingTests.length})
                  </span>
                </h2>
              </div>

              {pendingTests.length === 0 ? (
                <div className="rounded-2xl border border-emerald-200 bg-white p-8 sm:p-12 text-center space-y-2.5">
                  <CheckCircle2 className="h-10 w-10 text-emerald-600 mx-auto" />
                  <h3 className="text-base sm:text-lg font-semibold text-slate-900">
                    Semua Soal Sudah Selesai Dikerjakan
                  </h3>
                  <p className="text-sm text-slate-600 max-w-md mx-auto">
                    Tidak ada lagi soal tes yang perlu Anda kerjakan saat ini.
                  </p>
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 sm:gap-5">
                  {pendingTests.map((test) => (
                    <article
                      key={test.id}
                      className="rounded-2xl border border-slate-200 hover:border-emerald-400 hover:shadow-sm bg-white p-5 sm:p-6 flex flex-col justify-between gap-5 transition-all"
                    >
                      <div className="space-y-3">
                        <div className="flex items-center gap-2 text-xs text-slate-500">
                          <span className="font-mono font-semibold text-emerald-800">
                            {test.id}
                          </span>
                          <span aria-hidden="true">·</span>
                          <span className="inline-flex items-center gap-1 tabular-nums">
                            <Clock className="h-3.5 w-3.5 text-slate-400" />
                            {test.durasi} menit
                          </span>
                        </div>

                        <div className="space-y-1">
                          <h3 className="text-base sm:text-lg font-semibold text-slate-900 leading-snug">
                            {test.nama}
                          </h3>
                          <p className="text-xs text-slate-500">
                            Target peserta: {test.target}
                          </p>
                        </div>
                      </div>

                      <div className="pt-4 border-t border-slate-100">
                        <button
                          type="button"
                          onClick={() => {
                            setPrepError(null);
                            setSelectedTestForPrep(test);
                          }}
                          className="w-full min-h-[46px] inline-flex items-center justify-center gap-2 rounded-xl bg-emerald-700 px-4 py-2.5 text-sm font-semibold text-white hover:bg-emerald-800 active:scale-[0.99] transition-all whitespace-nowrap"
                        >
                          Mulai Tes
                          <ArrowRight className="h-4 w-4" />
                        </button>
                      </div>
                    </article>
                  ))}
                </div>
              )}
            </div>
          ) : (
            /* Untuk Calon Pegawai: tampilkan seluruh tes ditugaskan dengan badge Selesai */
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 sm:gap-5">
              {eligibleTests.map((test) => {
                const isDone = completedSet.has(test.id.toUpperCase());

                return (
                  <article
                    key={test.id}
                    className={`rounded-2xl border bg-white p-5 sm:p-6 flex flex-col justify-between gap-5 transition-all ${
                      isDone
                        ? 'border-emerald-200 bg-emerald-50/20'
                        : 'border-slate-200 hover:border-emerald-400 hover:shadow-sm'
                    }`}
                  >
                    <div className="space-y-3">
                      <div className="flex items-center justify-between gap-3">
                        <div className="flex items-center gap-2 text-xs text-slate-500">
                          <span className="font-mono font-semibold text-emerald-800">
                            {test.id}
                          </span>
                          <span aria-hidden="true">·</span>
                          <span className="inline-flex items-center gap-1 tabular-nums">
                            <Clock className="h-3.5 w-3.5 text-slate-400" />
                            {test.durasi} menit
                          </span>
                        </div>

                        {isDone && (
                          <span className="inline-flex items-center gap-1.5 rounded-md border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-xs font-semibold text-emerald-700 whitespace-nowrap shrink-0">
                            <CheckCircle2 className="h-3.5 w-3.5" />
                            Selesai
                          </span>
                        )}
                      </div>

                      <div className="space-y-1">
                        <h2 className="text-base sm:text-lg font-semibold text-slate-900 leading-snug">
                          {test.nama}
                        </h2>
                        <p className="text-xs text-slate-500">
                          Target peserta: {test.target}
                        </p>
                      </div>
                    </div>

                    <div className="pt-4 border-t border-slate-100">
                      {isDone ? (
                        <button
                          type="button"
                          disabled
                          className="w-full min-h-[46px] inline-flex items-center justify-center gap-2 rounded-xl border border-slate-200 bg-slate-100 px-4 py-2.5 text-sm font-semibold text-slate-500 cursor-not-allowed whitespace-nowrap"
                        >
                          <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                          Tes Sudah Selesai
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => {
                            setPrepError(null);
                            setSelectedTestForPrep(test);
                          }}
                          className="w-full min-h-[46px] inline-flex items-center justify-center gap-2 rounded-xl bg-emerald-700 px-4 py-2.5 text-sm font-semibold text-white hover:bg-emerald-800 active:scale-[0.99] transition-all whitespace-nowrap"
                        >
                          Mulai Tes
                          <ArrowRight className="h-4 w-4" />
                        </button>
                      )}
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </section>
      </main>

      {/* Pre-Exam Readiness Modal (Bottom-Sheet on HP, Centered Dialog on Tablet/Laptop) */}
      {selectedTestForPrep && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-900/60 backdrop-blur-xs p-0 sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="prep-modal-title"
        >
          <div className="w-full max-w-md rounded-t-2xl sm:rounded-2xl border border-slate-200 bg-white shadow-2xl overflow-hidden max-h-[92dvh] flex flex-col">
            <div className="sm:hidden flex justify-center pt-2.5 pb-1 bg-slate-50/70">
              <span className="h-1 w-10 rounded-full bg-slate-300" aria-hidden="true" />
            </div>

            <div className="flex items-center justify-between px-5 sm:px-6 py-4 border-b border-slate-200 bg-slate-50/70 shrink-0">
              <div className="min-w-0 pr-2">
                <p className="font-mono text-xs font-semibold text-emerald-700 tabular-nums">
                  {selectedTestForPrep.id} · {selectedTestForPrep.durasi} Menit
                </p>
                <h2
                  id="prep-modal-title"
                  className="text-base font-bold text-slate-900 truncate"
                >
                  {selectedTestForPrep.nama}
                </h2>
              </div>
              <button
                type="button"
                disabled={isPreparing}
                onClick={() => setSelectedTestForPrep(null)}
                className="h-10 w-10 flex items-center justify-center rounded-xl text-slate-400 hover:bg-slate-200/60 hover:text-slate-700 shrink-0"
                aria-label="Tutup dialog persiapan"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="p-5 sm:p-6 pb-safe overflow-y-auto space-y-5">
              <p className="text-sm text-slate-600 leading-relaxed">
                Sebelum memasuki ruang tes, pastikan Anda siap mengikuti ketentuan pengawasan berikut:
              </p>

              <ul className="space-y-3 text-sm text-slate-700">
                <li className="flex items-start gap-3">
                  <Camera className="h-4 w-4 text-emerald-700 shrink-0 mt-0.5" />
                  <span>
                    Izinkan akses <strong>Kamera</strong> agar pengawasan berjalan dan foto bukti otomatis dapat tersimpan ke Google Drive SDM.
                  </span>
                </li>
                <li className="flex items-start gap-3">
                  <ScanFace className="h-4 w-4 text-emerald-700 shrink-0 mt-0.5" />
                  <span>
                    Posisikan wajah menghadap layar. Gerakan <strong>menoleh kanan/kiri</strong> terlalu lama atau wajah hilang dari kamera akan terdeteksi dan memicu foto bukti.
                  </span>
                </li>
                <li className="flex items-start gap-3">
                  <Maximize2 className="h-4 w-4 text-emerald-700 shrink-0 mt-0.5" />
                  <span>
                    Layar masuk ke mode <strong>Layar Penuh</strong> serta akan memberi pengingat otomatis saat sisa waktu <strong>5 menit</strong> &amp; <strong>1 menit</strong>.
                  </span>
                </li>
                <li className="flex items-start gap-3">
                  <ShieldAlert className="h-4 w-4 text-amber-600 shrink-0 mt-0.5" />
                  <span>
                    Total pelanggaran (pindah tab, keluar layar penuh, atau menoleh kanan/kiri) ke-3 akan <strong>mengunci layar</strong> dan membutuhkan <strong>PIN Pengawas</strong>.
                  </span>
                </li>
              </ul>

              {prepError && (
                <div className="flex items-start gap-2.5 rounded-xl border border-red-200 bg-red-50 p-3.5 text-sm text-red-700">
                  <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
                  <span>{prepError}</span>
                </div>
              )}

              <div className="pt-3 flex flex-col-reverse sm:flex-row items-stretch sm:items-center justify-end gap-2.5 border-t border-slate-100">
                <button
                  type="button"
                  disabled={isPreparing}
                  onClick={() => setSelectedTestForPrep(null)}
                  className="min-h-[46px] rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-sm font-medium text-slate-700 hover:bg-slate-50 transition-colors"
                >
                  Batal
                </button>
                <button
                  type="button"
                  disabled={isPreparing}
                  onClick={handleConfirmStart}
                  className="min-h-[46px] inline-flex items-center justify-center gap-2 rounded-xl bg-emerald-700 px-5 py-2.5 text-sm font-semibold text-white hover:bg-emerald-800 active:scale-[0.99] disabled:opacity-60 transition-all whitespace-nowrap"
                >
                  {isPreparing ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" />
                      Mengaktifkan Kamera...
                    </>
                  ) : (
                    'Aktifkan Kamera & Mulai'
                  )}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Panel Admin SDM Modal — hanya dirender untuk pegawai unit SDM */}
      {isSdmAdmin && (
        <>
          <AdminPanelModal
            isOpen={isAdminOpen}
            onClose={() => setIsAdminOpen(false)}
            masterTests={masterTests}
            pegawaiList={pegawaiList}
            defaultAdminName={session.nama}
          />
          <UnlockPinModal
            isOpen={isUnlockPinOpen}
            onClose={() => setIsUnlockPinOpen(false)}
          />
        </>
      )}
    </div>
  );
};
