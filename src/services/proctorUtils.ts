export interface ViolationEvidenceFrame {
  timestamp: string;
  label: string;
  dataUrl: string;
}

/**
 * Memutar bunyi peringatan singkat via Web Audio API tanpa file audio eksternal.
 */
export function playProctorTone(level: 'notice' | 'warning' | 'urgent'): void {
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext })
        .webkitAudioContext;
    if (!AudioCtx) return;

    const ctx = new AudioCtx();
    const now = ctx.currentTime;

    const pattern =
      level === 'urgent'
        ? [
            { start: 0, freq: 880, dur: 0.14 },
            { start: 0.2, freq: 880, dur: 0.14 },
            { start: 0.4, freq: 1046, dur: 0.22 },
          ]
        : level === 'warning'
          ? [
              { start: 0, freq: 740, dur: 0.13 },
              { start: 0.18, freq: 620, dur: 0.18 },
            ]
          : [{ start: 0, freq: 660, dur: 0.16 }];

    for (const note of pattern) {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = level === 'urgent' ? 'triangle' : 'sine';
      osc.frequency.setValueAtTime(note.freq, now + note.start);

      gain.gain.setValueAtTime(0.0001, now + note.start);
      gain.gain.exponentialRampToValueAtTime(0.11, now + note.start + 0.02);
      gain.gain.exponentialRampToValueAtTime(
        0.0001,
        now + note.start + note.dur
      );

      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + note.start);
      osc.stop(now + note.start + note.dur + 0.02);
    }

    window.setTimeout(() => {
      ctx.close().catch(() => {
        // ignore
      });
    }, 900);
  } catch {
    // Abaikan jika browser memblokir autoplay audio
  }
}

export function formatClockStamp(date = new Date()): string {
  return date.toLocaleTimeString('id-ID', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  });
}

/**
 * Mengambil 1 frame snapshot terkompresi dari elemen video dengan stempel label opsional.
 */
export function captureVideoFrame(
  videoEl: HTMLVideoElement | null,
  maxWidth = 360,
  quality = 0.68,
  stampText?: string
): string {
  if (!videoEl || videoEl.videoWidth === 0 || videoEl.videoHeight === 0) {
    return '';
  }

  const scale = Math.min(1, maxWidth / videoEl.videoWidth);
  const width = Math.max(160, Math.round(videoEl.videoWidth * scale));
  const height = Math.max(120, Math.round(videoEl.videoHeight * scale));

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return '';

  // Mirror horizontal agar sesuai tampilan pratinjau peserta
  ctx.save();
  ctx.translate(width, 0);
  ctx.scale(-1, 1);
  ctx.drawImage(videoEl, 0, 0, width, height);
  ctx.restore();

  if (stampText) {
    const barHeight = 24;
    ctx.fillStyle = 'rgba(15, 23, 42, 0.84)';
    ctx.fillRect(0, height - barHeight, width, barHeight);
    ctx.fillStyle = '#fef3c7';
    ctx.font = 'bold 11px monospace';
    ctx.textBaseline = 'middle';
    ctx.fillText(stampText.slice(0, 44), 8, height - barHeight / 2);
  }

  return canvas.toDataURL('image/jpeg', quality);
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Gagal memuat gambar bukti'));
    img.src = src;
  });
}

/**
 * Menggabungkan foto bukti pelanggaran (maks 4) + foto selesai menjadi 1 file kolase JPEG ringkas
 * (~100-180 KB) agar hemat kuota Google Drive & cepat dikirim saat peserta ramai.
 */
export async function composeEvidenceCollage(
  evidenceFrames: ViolationEvidenceFrame[],
  finalSnapshot: string,
  headerText: string
): Promise<string> {
  const sources: string[] = [
    ...evidenceFrames.map((f) => f.dataUrl).filter(Boolean),
  ];
  if (finalSnapshot) {
    sources.push(finalSnapshot);
  }

  if (sources.length === 0) return '';
  if (sources.length === 1) return sources[0];

  try {
    const images = await Promise.all(sources.map(loadImage));
    const cols = 2;
    const rows = Math.ceil(images.length / cols);
    const tileW = 320;
    const tileH = 240;
    const gap = 6;
    const headerH = 30;

    const canvas = document.createElement('canvas');
    canvas.width = cols * tileW + (cols + 1) * gap;
    canvas.height = headerH + rows * tileH + (rows + 1) * gap;

    const ctx = canvas.getContext('2d');
    if (!ctx) return finalSnapshot || sources[0];

    ctx.fillStyle = '#0f172a';
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    // Header bar
    ctx.fillStyle = '#f8fafc';
    ctx.font = 'bold 12px sans-serif';
    ctx.textBaseline = 'middle';
    ctx.fillText(headerText.slice(0, 82), gap + 4, headerH / 2 + 1);

    images.forEach((img, idx) => {
      const col = idx % cols;
      const row = Math.floor(idx / cols);
      const x = gap + col * (tileW + gap);
      const y = headerH + gap + row * (tileH + gap);
      ctx.drawImage(img, x, y, tileW, tileH);
    });

    return canvas.toDataURL('image/jpeg', 0.66);
  } catch {
    return finalSnapshot || sources[0];
  }
}
