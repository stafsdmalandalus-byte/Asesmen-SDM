import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  Camera,
  CheckCircle2,
  Clock,
  CloudOff,
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
  Lock,
  Maximize2,
  ScanFace,
  ShieldAlert,
  X,
} from 'lucide-react';
import { simpanLogWithRetry } from '../services/gasApi';
import {
  detectHeadPoseWithFaceApi,
  initFaceApiModels,
  type HeadPoseStatus,
} from '../services/headPoseProctor';
import { enqueuePendingLog } from '../services/pendingLogQueue';
import {
  generateLockChallengeCode,
  verifyUniqueUnlockPin,
} from '../services/proctorUnlock';
import {
  captureVideoFrame,
  composeEvidenceCollage,
  formatClockStamp,
  playProctorTone,
  type ViolationEvidenceFrame,
} from '../services/proctorUtils';
import type { MasterTest, SimpanLogPayload, UserSession } from '../types';

interface ExamRoomViewProps {
  session: UserSession;
  test: MasterTest;
  cameraStream: MediaStream;
  onFinishSuccess: (completedTestId: string, queuedLocally?: boolean) => void;
}

const MAX_VIOLATIONS = 3;
const MAX_EVIDENCE_FRAMES = 4;
const HEAD_TURN_HOLD_MS = 1800; // Menoleh kanan/kiri terus-menerus >= 1,8 detik
const FACE_MISSING_HOLD_MS = 3200; // Wajah tidak terlihat >= 3,2 detik
const FACE_VIOLATION_COOLDOWN_MS = 4500;

interface WarningOverlayState {
  title: string;
  description: string;
  strikeCount: number;
}

function formatTimer(totalSeconds: number): string {
  const safe = Math.max(0, totalSeconds);
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

function normalizeFormEmbedUrl(url: string): string {
  const trimmed = url.trim();
  if (!trimmed) return trimmed;
  if (
    trimmed.includes('docs.google.com/forms') &&
    !trimmed.toLowerCase().includes('embedded=true')
  ) {
    return trimmed.includes('?')
      ? `${trimmed}&embedded=true`
      : `${trimmed}?embedded=true`;
  }
  return trimmed;
}

export const ExamRoomView: React.FC<ExamRoomViewProps> = ({
  session,
  test,
  cameraStream,
  onFinishSuccess,
}) => {
  const initialSeconds = Math.max(1, test.durasi) * 60;
  const [remainingSeconds, setRemainingSeconds] = useState(initialSeconds);
  const [timeWarningBanner, setTimeWarningBanner] = useState<{
    level: 'five' | 'one';
    message: string;
  } | null>(null);

  // Counter pelanggaran terpadu (pindah_tab mencakup pindah tab, keluar fullscreen, & toleh kanan/kiri)
  const [pindahTabCount, setPindahTabCount] = useState(0);
  const [faceViolationCount, setFaceViolationCount] = useState(0);
  const [evidenceCount, setEvidenceCount] = useState(0);
  const [warningMessage, setWarningMessage] = useState<string | null>(null);
  const [warningOverlay, setWarningOverlay] = useState<WarningOverlayState | null>(
    null
  );
  const [isLocked, setIsLocked] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState<boolean>(
    Boolean(document.fullscreenElement)
  );
  const [iframeLoaded, setIframeLoaded] = useState(false);
  const [isCameraMinimized, setIsCameraMinimized] = useState(false);

  // Status deteksi kepala face-api.js
  const [aiStatus, setAiStatus] = useState<'loading' | 'active' | 'fallback'>(
    'loading'
  );
  const [livePoseStatus, setLivePoseStatus] = useState<HeadPoseStatus>('center');
  const [poseHoldProgress, setPoseHoldProgress] = useState(0);

  // Unlock PIN state (Kode Kunci unik baru setiap kali layar dikunci)
  const [lockChallengeCode, setLockChallengeCode] = useState('');
  const [pinInput, setPinInput] = useState('');
  const [pinError, setPinError] = useState<string | null>(null);

  // Finish confirmation & submission state
  const [showFinishModal, setShowFinishModal] = useState(false);
  const [isSubmittingLog, setIsSubmittingLog] = useState(false);
  const [submitStatusText, setSubmitStatusText] = useState('Menyimpan Log...');
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [preparedPayload, setPreparedPayload] = useState<SimpanLogPayload | null>(
    null
  );

  const videoRef = useRef<HTMLVideoElement | null>(null);

  // Guard & proctoring refs
  const isFinishingRef = useRef(false);
  const isLockedRef = useRef(false);
  const hasOverlayRef = useRef(false);
  const isDetectingFrameRef = useRef(false);
  const lastTabViolationAtRef = useRef(0);
  const faceCooldownUntilRef = useRef(0);
  const graceUntilRef = useRef(Date.now() + 2500);

  const pindahTabRef = useRef(0);
  const faceCountRef = useRef(0);
  const violationDetailsRef = useRef<string[]>([]);
  const evidenceFramesRef = useRef<ViolationEvidenceFrame[]>([]);

  // Head-pose sustained timer refs
  const abnormalTypeRef = useRef<HeadPoseStatus>('center');
  const abnormalStartRef = useRef<number | null>(null);

  // Time warning triggered flags
  const warned5MinRef = useRef(false);
  const warned1MinRef = useRef(false);
  const warnedTimeUpRef = useRef(false);

  useEffect(() => {
    isLockedRef.current = isLocked;
  }, [isLocked]);

  useEffect(() => {
    hasOverlayRef.current = Boolean(warningOverlay);
  }, [warningOverlay]);

  // Attach live camera stream to preview video
  useEffect(() => {
    const videoEl = videoRef.current;
    if (!videoEl || !cameraStream) return;

    videoEl.srcObject = cameraStream;
    videoEl.play().catch(() => {
      // Autoplay fallback handled by muted + playsInline
    });

    return () => {
      videoEl.srcObject = null;
    };
  }, [cameraStream]);

  // Stop camera and exit fullscreen on finish
  const cleanupDevices = useCallback(async () => {
    cameraStream.getTracks().forEach((track) => {
      try {
        track.stop();
      } catch {
        // ignore
      }
    });

    if (document.fullscreenElement && document.exitFullscreen) {
      try {
        await document.exitFullscreen();
      } catch {
        // ignore
      }
    }
  }, [cameraStream]);

  // Safety net: stop camera tracks if component unmounts
  useEffect(() => {
    return () => {
      cameraStream.getTracks().forEach((track) => {
        try {
          track.stop();
        } catch {
          // ignore
        }
      });
    };
  }, [cameraStream]);

  // Countdown timer
  useEffect(() => {
    const interval = window.setInterval(() => {
      setRemainingSeconds((prev) => (prev > 0 ? prev - 1 : 0));
    }, 1000);

    return () => window.clearInterval(interval);
  }, []);

  // Peringatan waktu hampir habis (5 menit, 1 menit, dan 00:00)
  useEffect(() => {
    if (
      initialSeconds > 300 &&
      remainingSeconds === 300 &&
      !warned5MinRef.current
    ) {
      warned5MinRef.current = true;
      playProctorTone('notice');
      setTimeWarningBanner({
        level: 'five',
        message:
          'Peringatan Waktu: Sisa waktu pengerjaan tinggal 5 menit lagi. Mulai periksa kembali jawaban Anda.',
      });
    } else if (
      initialSeconds > 60 &&
      remainingSeconds === 60 &&
      !warned1MinRef.current
    ) {
      warned1MinRef.current = true;
      playProctorTone('warning');
      setTimeWarningBanner({
        level: 'one',
        message:
          'Peringatan Mendesak: Sisa waktu tinggal 1 menit lagi! Segera tekan tombol KIRIM di dalam formulir.',
      });
    } else if (remainingSeconds === 0 && !warnedTimeUpRef.current) {
      warnedTimeUpRef.current = true;
      setTimeWarningBanner(null);
      playProctorTone('urgent');
    }
  }, [remainingSeconds, initialSeconds]);

  // Pencatat pelanggaran terpadu -> seluruh pelanggaran (tab/fullscreen & toleh kanan/kiri) menambah counter pindah_tab
  const recordViolation = useCallback(
    (
      kind: 'tab' | 'face',
      overlayTitle: string,
      reason: string,
      shortCode: string
    ) => {
      const now = Date.now();
      if (isFinishingRef.current) return;
      if (now < graceUntilRef.current) return;

      if (kind === 'tab') {
        if (now - lastTabViolationAtRef.current < 800) return;
        lastTabViolationAtRef.current = now;
      } else {
        if (now < faceCooldownUntilRef.current) return;
        faceCooldownUntilRef.current = now + FACE_VIOLATION_COOLDOWN_MS;
        faceCountRef.current += 1;
        setFaceViolationCount(faceCountRef.current);
      }

      // Tambahkan langsung ke counter pindah_tab
      pindahTabRef.current += 1;
      const nextCount = pindahTabRef.current;
      setPindahTabCount(nextCount);

      const stamp = formatClockStamp();
      violationDetailsRef.current.push(`${stamp} ${shortCode}`);

      // Ambil foto bukti otomatis saat pelanggaran (maks 4 frame agar kolase tetap ringan)
      if (evidenceFramesRef.current.length < MAX_EVIDENCE_FRAMES) {
        const evidenceImg = captureVideoFrame(
          videoRef.current,
          320,
          0.66,
          `${stamp} · ${shortCode} (#${nextCount})`
        );
        if (evidenceImg) {
          evidenceFramesRef.current.push({
            timestamp: stamp,
            label: shortCode,
            dataUrl: evidenceImg,
          });
          setEvidenceCount(evidenceFramesRef.current.length);
        }
      }

      if (nextCount >= MAX_VIOLATIONS) {
        playProctorTone('urgent');
        setWarningOverlay(null);
        setWarningMessage(null);
        setPinInput('');
        setPinError(null);
        setLockChallengeCode(generateLockChallengeCode());
        setIsLocked(true);
      } else {
        playProctorTone('warning');
        setWarningMessage(
          `Peringatan (${nextCount}/${MAX_VIOLATIONS}): ${reason}. Pelanggaran ke-${MAX_VIOLATIONS} akan mengunci layar.`
        );
        if (kind === 'face') {
          setWarningOverlay({
            title: overlayTitle,
            description: reason,
            strikeCount: nextCount,
          });
        }
      }
    },
    []
  );

  // Listen to visibilitychange and fullscreenchange
  useEffect(() => {
    const handleVisibilityChange = () => {
      if (document.hidden && !isLockedRef.current) {
        recordViolation(
          'tab',
          'Perpindahan Tab Terdeteksi',
          'Anda terdeteksi berpindah tab atau jendela selama ujian berlangsung',
          'PINDAH TAB'
        );
      }
    };

    const handleFullscreenChange = () => {
      const currentlyFullscreen = Boolean(document.fullscreenElement);
      setIsFullscreen(currentlyFullscreen);

      if (!currentlyFullscreen && !isLockedRef.current) {
        recordViolation(
          'tab',
          'Keluar Mode Layar Penuh',
          'Anda keluar dari mode layar penuh (Fullscreen)',
          'KELUAR FULLSCREEN'
        );
      }
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);
    document.addEventListener('fullscreenchange', handleFullscreenChange);

    return () => {
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      document.removeEventListener('fullscreenchange', handleFullscreenChange);
    };
  }, [recordViolation]);

  // Deteksi Gerakan Kepala (Toleh Kanan / Toleh Kiri / Wajah Hilang) menggunakan face-api.js
  useEffect(() => {
    let cancelled = false;
    let timerId: number | null = null;

    initFaceApiModels()
      .then(() => {
        if (cancelled) return;
        setAiStatus('active');

        timerId = window.setInterval(async () => {
          if (cancelled || isDetectingFrameRef.current) return;
          const videoEl = videoRef.current;
          const now = Date.now();

          if (
            !videoEl ||
            isFinishingRef.current ||
            isLockedRef.current ||
            hasOverlayRef.current ||
            document.hidden ||
            now < graceUntilRef.current
          ) {
            abnormalStartRef.current = null;
            abnormalTypeRef.current = 'center';
            setPoseHoldProgress(0);
            return;
          }

          isDetectingFrameRef.current = true;
          try {
            const reading = await detectHeadPoseWithFaceApi(videoEl);
            if (cancelled) return;

            setLivePoseStatus(reading.status);

            if (reading.status === 'center') {
              abnormalStartRef.current = null;
              abnormalTypeRef.current = 'center';
              setPoseHoldProgress(0);
              return;
            }

            if (abnormalTypeRef.current !== reading.status) {
              abnormalTypeRef.current = reading.status;
              abnormalStartRef.current = now;
              setPoseHoldProgress(0);
              return;
            }

            const startedAt = abnormalStartRef.current ?? now;
            const elapsed = now - startedAt;
            const threshold =
              reading.status === 'missing'
                ? FACE_MISSING_HOLD_MS
                : HEAD_TURN_HOLD_MS;

            if (elapsed >= 350) {
              setPoseHoldProgress(
                Math.min(100, Math.round((elapsed / threshold) * 100))
              );
            }

            if (elapsed >= threshold) {
              abnormalStartRef.current = null;
              abnormalTypeRef.current = 'center';
              setPoseHoldProgress(0);

              if (reading.status === 'left') {
                recordViolation(
                  'face',
                  'Gerakan Toleh ke Kiri Terdeteksi',
                  'Kepala Anda terdeteksi menoleh ke kiri terlalu lama. Harap tetap menghadap lurus ke layar soal.',
                  'TOLEH KIRI'
                );
              } else if (reading.status === 'right') {
                recordViolation(
                  'face',
                  'Gerakan Toleh ke Kanan Terdeteksi',
                  'Kepala Anda terdeteksi menoleh ke kanan terlalu lama. Harap tetap menghadap lurus ke layar soal.',
                  'TOLEH KANAN'
                );
              } else {
                recordViolation(
                  'face',
                  'Wajah Tidak Terdeteksi di Kamera',
                  'Wajah Anda tidak terlihat di jangkauan kamera. Harap posisikan wajah di depan layar selama tes.',
                  'WAJAH HILANG'
                );
              }
            }
          } catch {
            // Abaikan error frame tunggal saat video transisi
          } finally {
            isDetectingFrameRef.current = false;
          }
        }, 300);
      })
      .catch(() => {
        if (!cancelled) {
          setAiStatus('fallback');
        }
      });

    return () => {
      cancelled = true;
      if (timerId !== null) {
        window.clearInterval(timerId);
      }
    };
  }, [recordViolation]);

  const handleDismissWarningOverlay = () => {
    // Beri jeda 2 detik agar peserta sempat meluruskan kepala setelah menutup overlay
    graceUntilRef.current = Date.now() + 2000;
    abnormalStartRef.current = null;
    abnormalTypeRef.current = 'center';
    setPoseHoldProgress(0);
    setWarningOverlay(null);
  };

  const handleEnterFullscreen = async () => {
    try {
      graceUntilRef.current = Date.now() + 1000;
      if (
        !document.fullscreenElement &&
        document.documentElement.requestFullscreen
      ) {
        await document.documentElement.requestFullscreen();
      }
    } catch {
      setWarningMessage(
        'Browser tidak mengizinkan layar penuh otomatis. Tetap fokus pada halaman soal ini.'
      );
    }
  };

  const handleUnlockSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setPinError(null);

    if (!verifyUniqueUnlockPin(lockChallengeCode, pinInput)) {
      setPinError(
        'PIN Pembuka tidak sesuai dengan Kode Kunci ini. Minta Admin SDM memasukkan Kode Kunci pada menu PIN Buka Kunci.'
      );
      return;
    }

    violationDetailsRef.current.push(
      `${formatClockStamp()} BUKA KUNCI (${lockChallengeCode})`
    );
    graceUntilRef.current = Date.now() + 3000;
    faceCooldownUntilRef.current = Date.now() + 4500;
    abnormalStartRef.current = null;
    abnormalTypeRef.current = 'center';
    setPoseHoldProgress(0);
    setPinInput('');
    setLockChallengeCode('');
    setIsLocked(false);
    setWarningMessage(
      'Layar dibuka kembali dengan PIN unik Pengawas. Pelanggaran berikutnya akan memunculkan Kode Kunci baru.'
    );

    try {
      if (
        !document.fullscreenElement &&
        document.documentElement.requestFullscreen
      ) {
        await document.documentElement.requestFullscreen();
      }
    } catch {
      // Non-blocking if browser rejects
    }
  };

  const buildSubmissionPayload = async (): Promise<SimpanLogPayload> => {
    if (preparedPayload) return preparedPayload;

    const finalStamp = `${formatClockStamp()} · SELESAI TES`;
    const finalSnapshot = captureVideoFrame(
      videoRef.current,
      480,
      0.7,
      evidenceFramesRef.current.length > 0 ? finalStamp : undefined
    );

    const photoData =
      evidenceFramesRef.current.length > 0
        ? await composeEvidenceCollage(
            evidenceFramesRef.current,
            finalSnapshot,
            `${session.nama} · ${test.id} · Pelanggaran: ${pindahTabRef.current} (Toleh/Wajah: ${faceCountRef.current})`
          )
        : finalSnapshot;

    const payload: SimpanLogPayload = {
      tipe: session.tipe,
      nama: session.nama,
      token: session.token,
      id_tes: test.id,
      nama_tes: test.nama,
      // pindah_tab mencatat total pelanggaran termasuk deteksi toleh kanan/kiri
      pindah_tab: pindahTabRef.current,
      pelanggaran_wajah: faceCountRef.current,
      total_pelanggaran: pindahTabRef.current,
      rincian_pelanggaran: violationDetailsRef.current.join(' | '),
      jumlah_bukti_foto:
        evidenceFramesRef.current.length + (finalSnapshot ? 1 : 0),
      foto_base64: photoData,
    };

    setPreparedPayload(payload);
    return payload;
  };

  const handleConfirmFinish = async () => {
    setSubmitError(null);
    setIsSubmittingLog(true);
    setSubmitStatusText('Menyiapkan foto bukti & menyimpan log...');
    isFinishingRef.current = true;

    try {
      const payload = await buildSubmissionPayload();
      setSubmitStatusText('Mengirim ke Google Drive & Spreadsheet...');

      await simpanLogWithRetry(payload, {
        maxAttempts: 4,
        onRetry: (nextAttempt, maxAttempts) => {
          setSubmitStatusText(
            `Server sedang ramai, mengirim ulang (${nextAttempt}/${maxAttempts})...`
          );
        },
      });

      await cleanupDevices();
      onFinishSuccess(test.id, false);
    } catch (err) {
      setIsSubmittingLog(false);
      setSubmitError(
        err instanceof Error
          ? err.message
          : 'Gagal terhubung ke server setelah beberapa percobaan. Anda bisa mencoba lagi atau menyimpan cadangan sementara di perangkat.'
      );
    }
  };

  const handleSaveOfflineFallback = async () => {
    setIsSubmittingLog(true);
    setSubmitStatusText('Menyimpan cadangan lokal...');
    try {
      const payload = await buildSubmissionPayload();
      enqueuePendingLog(payload);
      await cleanupDevices();
      onFinishSuccess(test.id, true);
    } finally {
      setIsSubmittingLog(false);
    }
  };

  const isTimeUp = remainingSeconds === 0;
  const isTimeCritical = remainingSeconds > 0 && remainingSeconds <= 60;
  const isTimeLow = remainingSeconds > 60 && remainingSeconds <= 300;

  const poseStatusLabel =
    aiStatus === 'loading'
      ? 'Memuat face-api...'
      : aiStatus === 'fallback'
        ? 'Kamera Aktif'
        : livePoseStatus === 'left'
          ? 'Menoleh Kiri'
          : livePoseStatus === 'right'
            ? 'Menoleh Kanan'
            : livePoseStatus === 'missing'
              ? 'Wajah Hilang'
              : 'Wajah Fokus';

  const isPoseAbnormal =
    aiStatus === 'active' && livePoseStatus !== 'center' && poseHoldProgress > 0;

  return (
    <div className="fixed inset-0 h-dvh z-40 flex flex-col bg-slate-100">
      {/* Responsive Top Proctoring Bar */}
      <header className="bg-white border-b border-slate-200 px-3 sm:px-6 py-2 sm:py-0 sm:h-16 flex flex-col sm:flex-row sm:items-center justify-between gap-2 sm:gap-4 shrink-0">
        {/* Row 1 on HP / Left Zone on Tablet+ */}
        <div className="flex items-center justify-between gap-2.5 min-w-0">
          <div className="flex items-center gap-2 min-w-0">
            <span className="font-mono text-xs font-bold text-emerald-800 bg-emerald-50 border border-emerald-200 rounded px-2 py-0.5 shrink-0">
              {test.id}
            </span>
            <h1 className="text-sm sm:text-base font-bold text-slate-900 truncate">
              {test.nama}
            </h1>
          </div>

          {/* Mobile Timer */}
          <div
            className={`sm:hidden flex items-center gap-1 font-mono text-sm font-bold tabular-nums whitespace-nowrap shrink-0 ${
              isTimeUp || isTimeCritical
                ? 'text-red-600'
                : isTimeLow
                  ? 'text-amber-600'
                  : 'text-slate-900'
            }`}
          >
            <Clock className="h-3.5 w-3.5 shrink-0" />
            <span>{formatTimer(remainingSeconds)}</span>
          </div>
        </div>

        {/* Row 2 on HP / Right Zone on Tablet+ */}
        <div className="flex items-center justify-between sm:justify-end gap-2.5 sm:gap-4 shrink-0">
          {/* Desktop/Tablet Timer */}
          <div
            className={`hidden sm:flex items-center gap-1.5 font-mono text-base font-bold tabular-nums whitespace-nowrap ${
              isTimeUp || isTimeCritical
                ? 'text-red-600'
                : isTimeLow
                  ? 'text-amber-600'
                  : 'text-slate-900'
            }`}
            title="Sisa waktu pengerjaan"
          >
            <Clock className="h-4 w-4 shrink-0" />
            <span>{formatTimer(remainingSeconds)}</span>
          </div>

          <span className="hidden sm:inline text-slate-200" aria-hidden="true">
            |
          </span>

          {/* Unified Violation Counter (pindah_tab) */}
          <div
            className={`flex items-center gap-1.5 text-xs sm:text-sm font-semibold tabular-nums whitespace-nowrap ${
              pindahTabCount >= MAX_VIOLATIONS
                ? 'text-red-600'
                : pindahTabCount > 0
                  ? 'text-amber-600'
                  : 'text-slate-600'
            }`}
            title={`Total pelanggaran tercatat pada pindah_tab (termasuk toleh kanan/kiri: ${faceViolationCount})`}
          >
            <ShieldAlert className="h-4 w-4 shrink-0" />
            <span>Pelanggaran:</span>
            <span className="font-mono">
              {pindahTabCount}/{MAX_VIOLATIONS}
            </span>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {!isFullscreen && !isLocked && (
              <button
                type="button"
                onClick={handleEnterFullscreen}
                className="min-h-[36px] sm:min-h-[38px] inline-flex items-center gap-1.5 rounded-lg border border-amber-300 bg-amber-50 px-2.5 sm:px-3 py-1.5 text-xs font-semibold text-amber-800 hover:bg-amber-100 transition-colors whitespace-nowrap shrink-0"
              >
                <Maximize2 className="h-3.5 w-3.5" />
                <span className="hidden md:inline">Layar Penuh</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => {
                setSubmitError(null);
                setShowFinishModal(true);
              }}
              className="min-h-[36px] sm:min-h-[40px] inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3 sm:px-4 py-1.5 sm:py-2 text-xs sm:text-sm font-semibold text-white hover:bg-emerald-700 active:scale-[0.99] transition-all whitespace-nowrap shrink-0"
            >
              <CheckCircle2 className="h-4 w-4" />
              Selesai Tes Ini
            </button>
          </div>
        </div>
      </header>

      {/* Time-Up Urgent Banner (00:00) */}
      {isTimeUp && (
        <div className="bg-red-600 text-white px-3 sm:px-6 py-2.5 flex flex-wrap items-center justify-between gap-2.5 shrink-0">
          <div className="flex items-start sm:items-center gap-2 text-xs sm:text-sm font-semibold">
            <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5 sm:mt-0" />
            <span>
              Waktu tes telah habis (00:00). Segera tekan tombol KIRIM di dalam formulir, lalu klik Selesai Tes Ini.
            </span>
          </div>
          <button
            type="button"
            onClick={() => {
              setSubmitError(null);
              setShowFinishModal(true);
            }}
            className="rounded-md bg-white px-3 py-1.5 text-xs font-bold text-red-700 hover:bg-red-50 transition-colors whitespace-nowrap"
          >
            Selesai Tes Ini
          </button>
        </div>
      )}

      {/* Time-Low Warning Banner (5 Menit & 1 Menit Tersisa) */}
      {!isTimeUp && timeWarningBanner && !isLocked && (
        <div
          className={`px-3 sm:px-6 py-2 flex items-center justify-between gap-3 shrink-0 border-b ${
            timeWarningBanner.level === 'one'
              ? 'bg-red-50 border-red-200 text-red-900'
              : 'bg-amber-50 border-amber-200 text-amber-950'
          }`}
        >
          <div className="flex items-start sm:items-center gap-2 text-xs sm:text-sm font-semibold">
            <Clock
              className={`h-4 w-4 shrink-0 mt-0.5 sm:mt-0 ${
                timeWarningBanner.level === 'one'
                  ? 'text-red-600'
                  : 'text-amber-600'
              }`}
            />
            <span>{timeWarningBanner.message}</span>
          </div>
          <button
            type="button"
            onClick={() => setTimeWarningBanner(null)}
            className="h-8 w-8 flex items-center justify-center rounded-lg hover:bg-black/5 shrink-0"
            aria-label="Tutup pengingat waktu"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {/* Early Head-Turn Notice Banner (saat mulai menoleh sebelum overlay peringatan muncul) */}
      {isPoseAbnormal && !isLocked && !warningOverlay && (
        <div className="bg-orange-600 text-white px-3 sm:px-6 py-2 flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2 text-xs sm:text-sm font-semibold">
            <ScanFace className="h-4 w-4 shrink-0" />
            <span>
              {livePoseStatus === 'left'
                ? 'Terdeteksi menoleh ke kiri — segera hadap lurus ke layar!'
                : livePoseStatus === 'right'
                  ? 'Terdeteksi menoleh ke kanan — segera hadap lurus ke layar!'
                  : 'Wajah tidak terlihat di kamera — harap posisikan wajah di depan layar!'}
            </span>
          </div>
          <div className="w-20 sm:w-28 h-2 rounded-full bg-white/30 overflow-hidden shrink-0">
            <div
              className="h-full bg-white transition-all duration-150"
              style={{ width: `${poseHoldProgress}%` }}
            />
          </div>
        </div>
      )}

      {/* Violation Warning Banner (Strikes 1 & 2) */}
      {warningMessage && !isLocked && (
        <div className="bg-amber-50 border-b border-amber-200 px-3 sm:px-6 py-2 flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-start sm:items-center gap-2 text-xs sm:text-sm font-medium text-amber-900">
            <AlertTriangle className="h-4 w-4 text-amber-600 shrink-0 mt-0.5 sm:mt-0" />
            <span>{warningMessage}</span>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            {!isFullscreen && (
              <button
                type="button"
                onClick={handleEnterFullscreen}
                className="rounded-md bg-amber-600 px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-amber-700 whitespace-nowrap"
              >
                Layar Penuh
              </button>
            )}
            <button
              type="button"
              onClick={() => setWarningMessage(null)}
              className="h-8 w-8 flex items-center justify-center rounded-lg text-amber-700 hover:bg-amber-100"
              aria-label="Tutup peringatan"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>
      )}

      {/* Main Center Google Form Iframe */}
      <main className="relative flex-1 w-full bg-slate-100 overflow-hidden">
        {!iframeLoaded && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-slate-50 z-10 px-4 text-center">
            <Loader2 className="h-7 w-7 animate-spin text-emerald-700" />
            <p className="text-sm font-medium text-slate-600">
              Memuat formulir soal {test.nama}...
            </p>
          </div>
        )}
        <iframe
          src={normalizeFormEmbedUrl(test.link)}
          title={test.nama}
          onLoad={() => setIframeLoaded(true)}
          className="w-full h-full border-0 bg-white"
          allow="fullscreen"
        />
      </main>

      {/* Bottom-Right Floating Camera Preview */}
      <div
        className={`fixed bottom-3 right-3 sm:bottom-4 sm:right-4 z-30 rounded-xl overflow-hidden border bg-slate-950 shadow-xl transition-all ${
          isPoseAbnormal
            ? 'border-orange-500 ring-2 ring-orange-500/40'
            : 'border-slate-800'
        } ${isCameraMinimized ? 'w-auto' : 'w-28 sm:w-44 lg:w-52'}`}
      >
        <div
          className={
            isCameraMinimized
              ? 'absolute inset-0 opacity-0 pointer-events-none w-[240px] h-[180px] -z-10'
              : 'relative aspect-4/3 bg-slate-900'
          }
        >
          <video
            ref={videoRef}
            autoPlay
            muted
            playsInline
            className="w-full h-full object-cover -scale-x-100"
          />

          {!isCameraMinimized && (
            <>
              <button
                type="button"
                onClick={() => setIsCameraMinimized(true)}
                className="absolute top-1.5 right-1.5 h-7 w-7 flex items-center justify-center rounded-md bg-black/60 text-white hover:bg-black/80 transition-colors"
                aria-label="Perkecil tampilan kamera"
                title="Perkecil tampilan kamera"
              >
                <EyeOff className="h-3.5 w-3.5" />
              </button>

              {isPoseAbnormal && (
                <div className="absolute inset-x-0 top-0 h-1 bg-black/50">
                  <div
                    className="h-full bg-orange-500 transition-all duration-150"
                    style={{ width: `${poseHoldProgress}%` }}
                  />
                </div>
              )}

              <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/90 via-black/55 to-transparent px-2 py-1.5 flex items-center justify-between gap-1 text-[10px] sm:text-[11px] font-medium text-white">
                <span className="inline-flex items-center gap-1 truncate">
                  <Camera
                    className={`h-3 w-3 shrink-0 ${
                      isPoseAbnormal ? 'text-orange-400' : 'text-emerald-400'
                    }`}
                  />
                  <span className="truncate">{poseStatusLabel}</span>
                </span>
                {evidenceCount > 0 && (
                  <span className="font-mono text-[10px] text-amber-300 shrink-0 tabular-nums">
                    {evidenceCount} foto
                  </span>
                )}
              </div>
            </>
          )}
        </div>

        {isCameraMinimized && (
          <button
            type="button"
            onClick={() => setIsCameraMinimized(false)}
            className="relative z-10 min-h-[38px] px-3 py-2 flex items-center gap-2 text-xs font-semibold text-white hover:bg-slate-800 transition-colors whitespace-nowrap"
            aria-label="Tampilkan pratinjau kamera"
          >
            <Camera
              className={`h-3.5 w-3.5 ${
                isPoseAbnormal ? 'text-orange-400' : 'text-emerald-400'
              }`}
            />
            <span>{isPoseAbnormal ? poseStatusLabel : 'Kamera Aktif'}</span>
            <Eye className="h-3.5 w-3.5 text-slate-300" />
          </button>
        )}
      </div>

      {/* Head-Turn / Missing-Face Warning Overlay (Strikes 1 & 2) */}
      {warningOverlay && !isLocked && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/75 backdrop-blur-xs p-4"
          role="alertdialog"
          aria-modal="true"
          aria-labelledby="head-turn-overlay-title"
        >
          <div className="w-full max-w-md rounded-2xl border border-amber-300 bg-white p-6 sm:p-7 shadow-2xl space-y-5 text-center">
            <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-amber-100 border border-amber-200 text-amber-700">
              <ScanFace className="h-7 w-7" />
            </div>

            <div className="space-y-2">
              <p className="font-mono text-xs font-bold uppercase tracking-wider text-amber-700 tabular-nums">
                Peringatan Pengawasan {warningOverlay.strikeCount}/{MAX_VIOLATIONS}
              </p>
              <h2
                id="head-turn-overlay-title"
                className="text-lg sm:text-xl font-bold text-slate-900"
              >
                {warningOverlay.title}
              </h2>
              <p className="text-sm text-slate-600 leading-relaxed">
                {warningOverlay.description}
              </p>
            </div>

            <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs sm:text-sm text-amber-900">
              Kejadian ini telah dicatat ke hitungan pelanggaran (
              <strong className="font-mono">
                {warningOverlay.strikeCount}/{MAX_VIOLATIONS}
              </strong>
              ) beserta foto bukti otomatis. Jika mencapai{' '}
              <strong>{MAX_VIOLATIONS} kali</strong>, layar soal akan dikunci dan
              membutuhkan <strong>PIN Pengawas</strong>.
            </div>

            <button
              type="button"
              onClick={handleDismissWarningOverlay}
              className="w-full min-h-[48px] rounded-xl bg-amber-600 px-5 py-3 text-sm font-semibold text-white hover:bg-amber-700 active:scale-[0.99] transition-all"
            >
              Saya Mengerti &amp; Kembali Fokus
            </button>
          </div>
        </div>
      )}

      {/* Lock Screen Overlay (3+ Violations -> Unique Per-Lock Challenge Code & Admin Unlock PIN) */}
      {isLocked && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/95 backdrop-blur-md p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="lock-screen-title"
        >
          <div className="w-full max-w-md rounded-2xl border border-red-900/50 bg-slate-900 p-6 sm:p-7 text-white shadow-2xl space-y-5">
            <div className="flex flex-col items-center text-center space-y-3">
              <div className="flex h-14 w-14 items-center justify-center rounded-full bg-red-600/20 border border-red-500/40 text-red-400">
                <Lock className="h-7 w-7" />
              </div>
              <div className="space-y-1.5">
                <h2
                  id="lock-screen-title"
                  className="text-xl font-bold tracking-tight text-white"
                >
                  Layar Tes Dikunci
                </h2>
                <p className="text-sm text-slate-300 leading-relaxed">
                  Pelanggaran pengawasan telah mencapai{' '}
                  <strong className="font-mono text-red-400">
                    {pindahTabCount} kali
                  </strong>{' '}
                  (termasuk toleh kanan/kiri: {faceViolationCount}). Sebutkan{' '}
                  <strong>Kode Kunci</strong> di bawah ini kepada Pengawas / Admin
                  SDM untuk mendapatkan <strong>PIN Buka sekali pakai</strong>.
                </p>
              </div>
            </div>

            {/* Unique Challenge Code Box */}
            <div className="rounded-xl border border-slate-700 bg-slate-950/90 px-4 py-3.5 text-center space-y-1">
              <p className="text-[11px] font-medium text-slate-400">
                Kode Kunci Sesi Ini ({session.nama.split(' ')[0]} · {test.id})
              </p>
              <p className="font-mono text-2xl sm:text-3xl font-bold tracking-[0.22em] text-amber-300 select-all tabular-nums">
                {lockChallengeCode}
              </p>
            </div>

            <form onSubmit={handleUnlockSubmit} className="space-y-4">
              {pinError && (
                <div className="flex items-start gap-2 rounded-xl border border-red-500/40 bg-red-950/60 px-3.5 py-2.5 text-sm text-red-200">
                  <AlertCircle className="h-4 w-4 shrink-0 mt-0.5 text-red-400" />
                  <span>{pinError}</span>
                </div>
              )}

              <div>
                <label
                  htmlFor="proctor-pin"
                  className="block text-xs font-semibold text-slate-300 mb-1.5"
                >
                  PIN Pembuka Unik dari Admin SDM
                </label>
                <div className="relative">
                  <KeyRound className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
                  <input
                    id="proctor-pin"
                    type="password"
                    inputMode="numeric"
                    maxLength={6}
                    value={pinInput}
                    onChange={(e) => {
                      setPinInput(e.target.value.replace(/\D/g, '').slice(0, 6));
                      setPinError(null);
                    }}
                    placeholder="Masukkan 6 digit PIN unik"
                    autoComplete="off"
                    autoFocus
                    className="w-full min-h-[48px] rounded-xl border border-slate-700 bg-slate-800 pl-10 pr-4 py-3 font-mono text-base tracking-[0.25em] text-white placeholder:font-sans placeholder:text-sm placeholder:tracking-normal placeholder:text-slate-400 focus:border-emerald-500 focus:outline-none focus:ring-2 focus:ring-emerald-500/30"
                  />
                </div>
              </div>

              <button
                type="submit"
                className="w-full min-h-[48px] rounded-xl bg-emerald-600 px-5 py-3 text-sm font-semibold text-white hover:bg-emerald-500 active:scale-[0.99] transition-all"
              >
                Buka Kunci Layar Soal
              </button>
            </form>
          </div>
        </div>
      )}

      {/* Finish Confirmation Modal (Bottom-Sheet on HP, Centered on Tablet/Laptop) */}
      {showFinishModal && !isLocked && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-900/65 backdrop-blur-xs p-0 sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="finish-modal-title"
        >
          <div className="w-full max-w-md rounded-t-2xl sm:rounded-2xl border border-slate-200 bg-white shadow-2xl overflow-hidden max-h-[92dvh] flex flex-col">
            <div className="sm:hidden flex justify-center pt-2.5 pb-1 bg-slate-50/80">
              <span
                className="h-1 w-10 rounded-full bg-slate-300"
                aria-hidden="true"
              />
            </div>

            <div className="px-5 sm:px-6 py-4 border-b border-slate-200 bg-slate-50/80 flex items-center justify-between shrink-0">
              <h2
                id="finish-modal-title"
                className="text-base font-bold text-slate-900"
              >
                Konfirmasi Selesai Tes
              </h2>
              <button
                type="button"
                disabled={isSubmittingLog}
                onClick={() => {
                  isFinishingRef.current = false;
                  setShowFinishModal(false);
                }}
                className="h-10 w-10 flex items-center justify-center rounded-xl text-slate-400 hover:bg-slate-200/70 hover:text-slate-700 disabled:opacity-40"
                aria-label="Tutup konfirmasi"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="p-5 sm:p-6 pb-safe overflow-y-auto space-y-5">
              <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 flex items-start gap-3">
                <AlertTriangle className="h-5 w-5 text-amber-600 shrink-0 mt-0.5" />
                <p className="text-sm font-semibold text-amber-950 leading-relaxed">
                  Pastikan Anda sudah menekan tombol KIRIM di dalam formulir
                </p>
              </div>

              <div className="text-sm text-slate-600 space-y-2">
                <p>
                  Setelah Anda menekan <strong>Ya, Simpan &amp; Selesai</strong>,
                  sistem akan menyimpan foto bukti pengawasan ke Google Drive dan
                  mencatat log penyelesaian ke server.
                </p>
                <div className="rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-600 font-mono tabular-nums">
                  <span>{test.id}</span>
                  <span>·</span>
                  <span>Total Pelanggaran: {pindahTabCount}</span>
                  <span>·</span>
                  <span>Toleh/Wajah: {faceViolationCount}</span>
                  {evidenceCount > 0 && (
                    <>
                      <span>·</span>
                      <span>Bukti: {evidenceCount + 1} foto</span>
                    </>
                  )}
                </div>
              </div>

              {submitError && (
                <div className="space-y-2.5 rounded-xl border border-red-200 bg-red-50 p-3.5 text-sm text-red-700">
                  <div className="flex items-start gap-2.5">
                    <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
                    <span>{submitError}</span>
                  </div>
                  <button
                    type="button"
                    disabled={isSubmittingLog}
                    onClick={handleSaveOfflineFallback}
                    className="w-full min-h-[42px] inline-flex items-center justify-center gap-2 rounded-lg border border-red-300 bg-white px-3.5 py-2 text-xs font-semibold text-red-700 hover:bg-red-50 transition-colors"
                  >
                    <CloudOff className="h-4 w-4" />
                    Simpan Cadangan di Perangkat &amp; Kembali ke Lobby
                  </button>
                </div>
              )}

              <div className="pt-3 flex flex-col-reverse sm:flex-row items-stretch sm:items-center justify-end gap-2.5 border-t border-slate-100">
                <button
                  type="button"
                  disabled={isSubmittingLog}
                  onClick={() => {
                    isFinishingRef.current = false;
                    setShowFinishModal(false);
                  }}
                  className="min-h-[46px] rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50 transition-colors"
                >
                  Kembali ke Soal
                </button>
                <button
                  type="button"
                  disabled={isSubmittingLog}
                  onClick={handleConfirmFinish}
                  className="min-h-[46px] inline-flex items-center justify-center gap-2 rounded-xl bg-emerald-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-emerald-700 active:scale-[0.99] disabled:opacity-60 transition-all whitespace-nowrap"
                >
                  {isSubmittingLog ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" />
                      {submitStatusText}
                    </>
                  ) : submitError ? (
                    'Coba Kirim Ulang'
                  ) : (
                    'Ya, Simpan & Selesai'
                  )}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
