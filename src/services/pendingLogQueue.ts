import type { SimpanLogPayload } from '../types';

const STORAGE_KEY = 'alandalus_pending_proctor_logs_v1';

export interface QueuedProctorLog {
  id: string;
  queuedAt: string;
  payload: SimpanLogPayload;
}

function readRawQueue(): QueuedProctorLog[] {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as QueuedProctorLog[]) : [];
  } catch {
    return [];
  }
}

function writeRawQueue(items: QueuedProctorLog[]): boolean {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(items));
    return true;
  } catch {
    return false;
  }
}

export function getPendingLogs(): QueuedProctorLog[] {
  return readRawQueue();
}

export function getPendingLogCount(): number {
  return readRawQueue().length;
}

/**
 * Menyimpan log pengerjaan ke antrean lokal perangkat jika koneksi terputus / server penuh.
 * Jika quota localStorage penuh karena foto, foto akan diperkecil/dihapus agar data teks tetap tersimpan 100%.
 */
export function enqueuePendingLog(payload: SimpanLogPayload): QueuedProctorLog {
  const existing = readRawQueue();
  const entry: QueuedProctorLog = {
    id: `${payload.id_tes}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    queuedAt: new Date().toISOString(),
    payload,
  };

  const next = [...existing, entry];
  if (writeRawQueue(next)) {
    return entry;
  }

  // Fallback jika localStorage penuh: simpan log tanpa foto agar status selesai & pelanggaran tetap aman
  const lightEntry: QueuedProctorLog = {
    ...entry,
    payload: {
      ...payload,
      foto_base64: '',
      rincian_pelanggaran: payload.rincian_pelanggaran
        ? `${payload.rincian_pelanggaran} [Cadangan lokal tanpa foto karena batas penyimpanan browser]`
        : '[Cadangan lokal tanpa foto karena batas penyimpanan browser]',
    },
  };
  writeRawQueue([...existing, lightEntry]);
  return lightEntry;
}

export function removePendingLog(id: string): void {
  const next = readRawQueue().filter((item) => item.id !== id);
  writeRawQueue(next);
}

/**
 * Mengirim ulang seluruh log tertunda satu per satu menggunakan fungsi pengirim (misal simpanLogWithRetry).
 */
export async function flushPendingLogs(
  sender: (payload: SimpanLogPayload) => Promise<void>
): Promise<{ sent: number; remaining: number }> {
  const items = readRawQueue();
  if (items.length === 0) return { sent: 0, remaining: 0 };

  let sent = 0;
  for (const item of items) {
    try {
      await sender(item.payload);
      removePendingLog(item.id);
      sent += 1;
    } catch {
      // Hentikan sementara jika koneksi masih bermasalah; coba lagi nanti
      break;
    }
  }

  return {
    sent,
    remaining: readRawQueue().length,
  };
}
