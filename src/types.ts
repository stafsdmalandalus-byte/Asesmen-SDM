export interface PegawaiItem {
  nama: string;
  unit: string;
}

export interface MasterTest {
  id: string;
  nama: string;
  link: string;
  durasi: number; // dalam menit
  target: string; // misal: "Semua", "Pegawai", "Calon Pegawai"
}

export type ParticipantType = 'Pegawai' | 'Calon Pegawai';

export interface UserSession {
  tipe: ParticipantType;
  nama: string;
  info: string; // Unit kerja untuk Pegawai, Posisi untuk Calon Pegawai
  token: string; // Kosong untuk Pegawai
  tes_ditugaskan: string[]; // Array kode tes, misal ["T01", "T02"]
  tes_selesai: string[]; // Array kode tes yang sudah selesai
}

export interface InitialDataResponse {
  pegawai: PegawaiItem[];
  master_tes: MasterTest[];
}

export interface GenerateTokenPayload {
  pin: string;
  nama_admin?: string;
  nama_calon: string;
  posisi: string;
  tes_ditugaskan: string[]; // Array kode tes sesuai GAS: req.tes_ditugaskan.join(",")
}

export interface GenerateTokenResult {
  token: string;
  pesan?: string;
}

export interface SimpanLogPayload {
  tipe: ParticipantType;
  nama: string;
  token: string;
  id_tes: string;
  nama_tes: string;
  pindah_tab: number;
  pelanggaran_wajah?: number;
  total_pelanggaran?: number;
  rincian_pelanggaran?: string;
  jumlah_bukti_foto?: number;
  foto_base64: string;
}

export interface AdminLogEntry {
  waktu: string;
  tipe: string;
  nama: string;
  token: string;
  id_tes: string;
  nama_tes: string;
  pindah_tab: number;
  toleh_wajah: number;
  total_pelanggaran: number;
  rincian_pelanggaran: string;
  jumlah_foto: number;
  link_bukti: string;
}

export interface AdminCalonTokenEntry {
  token: string;
  nama_calon: string;
  posisi: string;
  tes_ditugaskan: string[];
  status: string;
  waktu_dibuat: string;
  admin_pembuat: string;
}

export interface AdminLaporanResponse {
  logs: AdminLogEntry[];
  calon_tokens: AdminCalonTokenEntry[];
  fetchedAt: string;
  isLiveFromGas: boolean;
  needsGasUpdate?: boolean;
  notice?: string;
}
