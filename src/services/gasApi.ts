import type {
  AdminCalonTokenEntry,
  AdminLaporanResponse,
  AdminLogEntry,
  GenerateTokenPayload,
  GenerateTokenResult,
  InitialDataResponse,
  MasterTest,
  PegawaiItem,
  SimpanLogPayload,
  UserSession,
} from '../types';

export const GAS_WEB_APP_URL =
  'https://script.google.com/macros/s/AKfycbw1hFz8Dej06qjyEcVeigFskTQvLD9dns0m1mnhuFM7DQ-rO80VmjYZDqC8hOQnNiYRzQ/exec';

interface RawGasResponse {
  status?: string;
  success?: boolean;
  ok?: boolean;
  error?: string;
  message?: string;
  pesan?: string;
  data?: Record<string, unknown>;
  pegawai?: unknown[];
  master_tes?: unknown[];
  nama?: string;
  nama_calon?: string;
  unit?: string;
  posisi?: string;
  token?: string;
  tipe?: string;
  tes_ditugaskan?: string | string[];
  tes_selesai?: string | string[];
  [key: string]: unknown;
}

function parseTestCodeList(value: unknown): string[] {
  if (!value) return [];
  if (Array.isArray(value)) {
    return value
      .map((item) => String(item).trim().toUpperCase())
      .filter(Boolean);
  }
  if (typeof value === 'string') {
    return value
      .split(/[,;|]+/)
      .map((item) => item.trim().toUpperCase())
      .filter(Boolean);
  }
  return [];
}

function isGasSuccess(res: RawGasResponse): boolean {
  if (res.success === true || res.ok === true) return true;
  if (typeof res.status === 'string') {
    const normalized = res.status.trim().toLowerCase();
    return normalized === 'ok' || normalized === 'success' || normalized === 'berhasil';
  }
  return false;
}

function extractGasError(res: RawGasResponse, fallback: string): string {
  const msg = res.pesan || res.message || res.error;
  if (typeof msg === 'string' && msg.trim().length > 0) {
    return msg.trim();
  }
  return fallback;
}

async function postToGas(payload: Record<string, unknown>): Promise<RawGasResponse> {
  let response: Response;
  try {
    response = await fetch(GAS_WEB_APP_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'text/plain;charset=utf-8',
      },
      body: JSON.stringify(payload),
      redirect: 'follow',
    });
  } catch {
    throw new Error(
      'Gagal terhubung ke server Google Apps Script. Periksa koneksi internet Anda lalu coba lagi.'
    );
  }

  if (!response.ok) {
    throw new Error(`Server mengembalikan status ${response.status}. Silakan coba beberapa saat lagi.`);
  }

  const rawText = await response.text();
  try {
    return JSON.parse(rawText) as RawGasResponse;
  } catch {
    throw new Error('Respon server tidak valid (bukan format JSON). Pastikan Web App GAS aktif.');
  }
}

export async function fetchInitialData(): Promise<InitialDataResponse> {
  let response: Response;
  try {
    response = await fetch(GAS_WEB_APP_URL, {
      method: 'GET',
      redirect: 'follow',
    });
  } catch {
    throw new Error(
      'Gagal memuat data pegawai dan daftar tes dari server. Periksa koneksi internet Anda.'
    );
  }

  if (!response.ok) {
    throw new Error(`Gagal memuat data awal (HTTP ${response.status}).`);
  }

  const rawText = await response.text();
  let parsed: RawGasResponse;
  try {
    parsed = JSON.parse(rawText) as RawGasResponse;
  } catch {
    throw new Error('Respon data awal dari server tidak dapat dibaca.');
  }

  if (!isGasSuccess(parsed) && !Array.isArray(parsed.pegawai)) {
    throw new Error(extractGasError(parsed, 'Server gagal mengembalikan daftar pegawai.'));
  }

  const pegawaiList: PegawaiItem[] = Array.isArray(parsed.pegawai)
    ? parsed.pegawai
        .map((item) => {
          if (typeof item === 'string') {
            return { nama: item.trim(), unit: '' };
          }
          if (item && typeof item === 'object') {
            const obj = item as Record<string, unknown>;
            return {
              nama: String(obj.nama ?? '').trim(),
              unit: String(obj.unit ?? obj.divisi ?? '').trim(),
            };
          }
          return { nama: '', unit: '' };
        })
        .filter((p) => p.nama.length > 0)
    : [];

  const masterTesList: MasterTest[] = Array.isArray(parsed.master_tes)
    ? parsed.master_tes
        .map((item) => {
          const obj = (item ?? {}) as Record<string, unknown>;
          return {
            id: String(obj.id ?? '').trim().toUpperCase(),
            nama: String(obj.nama ?? '').trim(),
            link: String(obj.link ?? '').trim(),
            durasi: Number(obj.durasi) > 0 ? Number(obj.durasi) : 30,
            target: String(obj.target ?? 'Semua').trim() || 'Semua',
          };
        })
        .filter((t) => t.id.length > 0 && t.nama.length > 0)
    : [];

  return {
    pegawai: pegawaiList,
    master_tes: masterTesList,
  };
}

export async function loginPegawai(
  nama: string,
  password: string,
  fallbackUnit = ''
): Promise<UserSession> {
  const res = await postToGas({
    action: 'loginPegawai',
    nama,
    password,
  });

  if (!isGasSuccess(res)) {
    throw new Error(extractGasError(res, 'Nama atau password pegawai tidak sesuai.'));
  }

  const data = (res.data ?? res) as RawGasResponse;
  const resolvedNama = String(data.nama ?? res.nama ?? nama).trim();
  const resolvedUnit = String(data.unit ?? res.unit ?? fallbackUnit).trim();

  return {
    tipe: 'Pegawai',
    nama: resolvedNama,
    info: resolvedUnit || 'Pegawai Al-Andalus',
    token: '',
    tes_ditugaskan: parseTestCodeList(data.tes_ditugaskan ?? res.tes_ditugaskan),
    tes_selesai: parseTestCodeList(data.tes_selesai ?? res.tes_selesai),
  };
}

export async function loginCalon(token: string): Promise<UserSession> {
  const cleanedToken = token.trim();
  const res = await postToGas({
    action: 'loginCalon',
    token: cleanedToken,
  });

  if (!isGasSuccess(res)) {
    throw new Error(extractGasError(res, 'Token tidak valid atau sudah tidak aktif.'));
  }

  const data = (res.data ?? res) as RawGasResponse;
  const resolvedNama = String(
    data.nama ?? data.nama_calon ?? res.nama ?? res.nama_calon ?? 'Calon Pegawai'
  ).trim();
  const resolvedPosisi = String(
    data.posisi ?? data.unit ?? res.posisi ?? res.unit ?? 'Calon Pegawai'
  ).trim();

  return {
    tipe: 'Calon Pegawai',
    nama: resolvedNama,
    info: resolvedPosisi,
    token: String(data.token ?? res.token ?? cleanedToken).trim(),
    tes_ditugaskan: parseTestCodeList(data.tes_ditugaskan ?? res.tes_ditugaskan),
    tes_selesai: parseTestCodeList(data.tes_selesai ?? res.tes_selesai),
  };
}

export async function generateToken(payload: GenerateTokenPayload): Promise<GenerateTokenResult> {
  const res = await postToGas({
    action: 'generateToken',
    pin: payload.pin,
    nama_admin: payload.nama_admin ?? '',
    nama_calon: payload.nama_calon,
    posisi: payload.posisi,
    tes_ditugaskan: payload.tes_ditugaskan,
  });

  if (!isGasSuccess(res)) {
    throw new Error(extractGasError(res, 'PIN Admin SDM salah atau gagal membuat token.'));
  }

  const data = (res.data ?? res) as RawGasResponse;
  const generated = String(data.token ?? res.token ?? '').trim();
  if (!generated) {
    throw new Error('Server berhasil merespon, tetapi token tidak ditemukan pada respon.');
  }

  return {
    token: generated,
    pesan: typeof res.pesan === 'string' ? res.pesan : undefined,
  };
}

export async function simpanLog(payload: SimpanLogPayload): Promise<void> {
  const res = await postToGas({
    action: 'simpanLog',
    tipe: payload.tipe,
    nama: payload.nama,
    token: payload.token,
    id_tes: payload.id_tes,
    nama_tes: payload.nama_tes,
    pindah_tab: payload.pindah_tab,
    pelanggaran_wajah: payload.pelanggaran_wajah ?? 0,
    total_pelanggaran:
      payload.total_pelanggaran ??
      payload.pindah_tab + (payload.pelanggaran_wajah ?? 0),
    rincian_pelanggaran: payload.rincian_pelanggaran ?? '',
    jumlah_bukti_foto: payload.jumlah_bukti_foto ?? (payload.foto_base64 ? 1 : 0),
    foto_base64: payload.foto_base64,
  });

  if (!isGasSuccess(res)) {
    throw new Error(extractGasError(res, 'Gagal menyimpan log pengerjaan tes ke server.'));
  }
}

/**
 * Mengirim log pengerjaan dengan mekanisme auto-retry bertingkat + jeda acak (jitter)
 * agar puluhan hingga ratusan peserta yang klik selesai bersamaan tetap masuk dengan aman.
 */
export async function simpanLogWithRetry(
  payload: SimpanLogPayload,
  options?: {
    maxAttempts?: number;
    onRetry?: (nextAttempt: number, maxAttempts: number) => void;
  }
): Promise<void> {
  const maxAttempts = options?.maxAttempts ?? 4;
  let lastError: unknown = null;

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      await simpanLog(payload);
      return;
    } catch (err) {
      lastError = err;
      if (attempt >= maxAttempts) break;

      options?.onRetry?.(attempt + 1, maxAttempts);
      // Exponential backoff + random jitter (700-1300ms, 1500-2500ms, 3000-4500ms)
      const baseDelay = 700 * Math.pow(2, attempt - 1);
      const jitter = Math.floor(Math.random() * 750);
      await new Promise((resolve) => window.setTimeout(resolve, baseDelay + jitter));
    }
  }

  throw lastError instanceof Error
    ? lastError
    : new Error('Gagal menyimpan log ke server setelah beberapa kali percobaan.');
}

export async function cekStatusPegawai(nama: string): Promise<string[]> {
  const res = await postToGas({
    action: 'cekStatusPegawai',
    nama,
  });

  if (!isGasSuccess(res)) {
    throw new Error(extractGasError(res, 'Gagal menyegarkan status tes dari server.'));
  }

  const data = (res.data ?? res) as RawGasResponse;
  return parseTestCodeList(data.tes_selesai ?? res.tes_selesai);
}

function normalizeAdminLogs(raw: unknown): AdminLogEntry[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .map((item) => {
      const obj = (item ?? {}) as Record<string, unknown>;
      const pindahTab = Number(obj.pindah_tab ?? 0) || 0;
      const tolehWajah = Number(obj.toleh_wajah ?? obj.pelanggaran_wajah ?? 0) || 0;
      const totalPelanggaran =
        obj.total_pelanggaran !== undefined && obj.total_pelanggaran !== ''
          ? Number(obj.total_pelanggaran) || 0
          : Math.max(pindahTab, pindahTab + tolehWajah);

      return {
        waktu: String(obj.waktu ?? '').trim(),
        tipe: String(obj.tipe ?? '').trim(),
        nama: String(obj.nama ?? '').trim(),
        token: String(obj.token ?? '').trim().toUpperCase(),
        id_tes: String(obj.id_tes ?? '').trim().toUpperCase(),
        nama_tes: String(obj.nama_tes ?? '').trim(),
        pindah_tab: pindahTab,
        toleh_wajah: tolehWajah,
        total_pelanggaran: totalPelanggaran,
        rincian_pelanggaran: String(obj.rincian_pelanggaran ?? '').trim(),
        jumlah_foto: Number(obj.jumlah_foto ?? 0) || 0,
        link_bukti: String(obj.link_bukti ?? obj.link_bukti_drive ?? '').trim(),
      };
    })
    .filter((entry) => entry.nama.length > 0 && entry.id_tes.length > 0);
}

function normalizeAdminCalonTokens(raw: unknown): AdminCalonTokenEntry[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .map((item) => {
      const obj = (item ?? {}) as Record<string, unknown>;
      return {
        token: String(obj.token ?? '').trim().toUpperCase(),
        nama_calon: String(obj.nama_calon ?? obj.nama ?? '').trim(),
        posisi: String(obj.posisi ?? obj.jabatan ?? '').trim(),
        tes_ditugaskan: parseTestCodeList(obj.tes_ditugaskan),
        status: String(obj.status ?? 'Aktif').trim() || 'Aktif',
        waktu_dibuat: String(obj.waktu_dibuat ?? '').trim(),
        admin_pembuat: String(obj.admin_pembuat ?? '').trim(),
      };
    })
    .filter((entry) => entry.token.length > 0);
}

export async function fetchAdminLaporan(payload: {
  nama_admin: string;
  pin: string;
}): Promise<AdminLaporanResponse> {
  const res = await postToGas({
    action: 'getAdminLaporan',
    nama_admin: payload.nama_admin,
    pin: payload.pin,
  });

  if (!isGasSuccess(res)) {
    const errText = extractGasError(res, 'Gagal memuat laporan admin dari server.');
    const isMissingAction =
      errText.toLowerCase().includes('action tidak dikenali') ||
      errText.toLowerCase().includes('getadminlaporan');

    if (isMissingAction) {
      return {
        logs: [],
        calon_tokens: [],
        fetchedAt: new Date().toISOString(),
        isLiveFromGas: false,
        needsGasUpdate: true,
        notice:
          'Kode Apps Script belum memiliki action getAdminLaporan. Data Pegawai tetap tampil dari rekap cleansing; perbarui Code.gs untuk memuat log pengawasan & data Calon Pegawai secara real-time.',
      };
    }

    throw new Error(errText);
  }

  const data = (res.data ?? res) as RawGasResponse;
  return {
    logs: normalizeAdminLogs(data.logs ?? res.logs),
    calon_tokens: normalizeAdminCalonTokens(data.calon_tokens ?? res.calon_tokens),
    fetchedAt: new Date().toISOString(),
    isLiveFromGas: true,
    needsGasUpdate: false,
  };
}

