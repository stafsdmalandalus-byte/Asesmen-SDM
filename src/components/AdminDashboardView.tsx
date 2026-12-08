import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  ArrowLeft,
  Check,
  CheckCircle2,
  Clock,
  Download,
  ExternalLink,
  FileSpreadsheet,
  KeyRound,
  LockOpen,
  Minus,
  Plus,
  RefreshCw,
  Search,
  ShieldAlert,
  UserCheck,
  Users,
  X,
} from 'lucide-react';
import {
  getCompletedPegawaiTestIdsFromCleansing,
  type CleansingLookup,
} from '../services/cleansingData';
import { fetchAdminLaporan } from '../services/gasApi';
import type {
  AdminCalonTokenEntry,
  AdminLaporanResponse,
  AdminLogEntry,
  MasterTest,
  PegawaiItem,
  UserSession,
} from '../types';
import { AdminPanelModal } from './AdminPanelModal';
import { UnlockPinModal } from './UnlockPinModal';

interface AdminDashboardViewProps {
  session: UserSession;
  adminPin: string;
  pegawaiList: PegawaiItem[];
  masterTests: MasterTest[];
  cleansingLookup: CleansingLookup | null;
  onBackToLobby: () => void;
}

type AdminSection = 'pegawai' | 'calon' | 'log';
type ProgressFilter = 'all' | 'complete' | 'partial' | 'none';

interface PegawaiReportRow {
  nama: string;
  unit: string;
  completedIds: Set<string>;
  cleansingIds: Set<string>;
  portalLogByTest: Map<string, AdminLogEntry>;
  logs: AdminLogEntry[];
  completedCount: number;
  totalCount: number;
  percent: number;
  status: 'complete' | 'partial' | 'none';
  totalViolations: number;
  lastActivity: string;
}

interface CalonReportRow {
  token: string;
  nama: string;
  posisi: string;
  statusToken: string;
  waktuDibuat: string;
  adminPembuat: string;
  assignedTests: MasterTest[];
  completedIds: Set<string>;
  logByTest: Map<string, AdminLogEntry>;
  logs: AdminLogEntry[];
  completedCount: number;
  totalCount: number;
  percent: number;
  status: 'complete' | 'partial' | 'none';
  totalViolations: number;
  lastActivity: string;
}

function normalizeNameKey(name: string): string {
  return String(name || '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

function escapeCsvField(value: string | number): string {
  const str = String(value ?? '');
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

function triggerCsvDownload(filename: string, headers: string[], rows: (string | number)[][]) {
  const csvLines = [
    headers.map(escapeCsvField).join(','),
    ...rows.map((row) => row.map(escapeCsvField).join(',')),
  ];
  const blob = new Blob(['\uFEFF' + csvLines.join('\r\n')], {
    type: 'text/csv;charset=utf-8;',
  });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  URL.revokeObjectURL(url);
}

function formatDateStamp(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}${m}${d}`;
}

export const AdminDashboardView: React.FC<AdminDashboardViewProps> = ({
  session,
  adminPin,
  pegawaiList,
  masterTests,
  cleansingLookup,
  onBackToLobby,
}) => {
  const [activeSection, setActiveSection] = useState<AdminSection>('pegawai');
  const [laporan, setLaporan] = useState<AdminLaporanResponse | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [isTokenModalOpen, setIsTokenModalOpen] = useState(false);
  const [isUnlockPinModalOpen, setIsUnlockPinModalOpen] = useState(false);

  // Filters: Pegawai
  const [pegawaiSearch, setPegawaiSearch] = useState('');
  const [unitFilter, setUnitFilter] = useState('ALL');
  const [pegawaiStatusFilter, setPegawaiStatusFilter] =
    useState<ProgressFilter>('all');

  // Filters: Calon Pegawai
  const [calonSearch, setCalonSearch] = useState('');
  const [calonStatusFilter, setCalonStatusFilter] =
    useState<ProgressFilter>('all');

  // Filters: Log Pengawasan
  const [logSearch, setLogSearch] = useState('');
  const [logTypeFilter, setLogTypeFilter] = useState<'all' | 'Pegawai' | 'Calon Pegawai'>('all');
  const [logViolationOnly, setLogViolationOnly] = useState(false);

  // Detail modal state
  const [selectedPegawaiDetail, setSelectedPegawaiDetail] =
    useState<PegawaiReportRow | null>(null);
  const [selectedCalonDetail, setSelectedCalonDetail] =
    useState<CalonReportRow | null>(null);

  const loadLaporan = useCallback(async () => {
    setIsLoading(true);
    setLoadError(null);
    try {
      const data = await fetchAdminLaporan({
        nama_admin: session.nama,
        pin: adminPin,
      });
      setLaporan(data);
    } catch (err) {
      setLoadError(
        err instanceof Error
          ? err.message
          : 'Gagal memuat laporan asesmen dari server.'
      );
    } finally {
      setIsLoading(false);
    }
  }, [session.nama, adminPin]);

  useEffect(() => {
    loadLaporan();
  }, [loadLaporan]);

  // Daftar modul tes khusus Pegawai (T07-T12 / target Pegawai atau Semua)
  const pegawaiTests = useMemo(() => {
    return masterTests.filter((t) => {
      const tg = t.target.trim().toLowerCase();
      return (
        tg === '' ||
        tg === 'semua' ||
        tg === 'pegawai' ||
        (tg.includes('pegawai') && !tg.includes('calon'))
      );
    });
  }, [masterTests]);

  const masterTestById = useMemo(() => {
    const map = new Map<string, MasterTest>();
    masterTests.forEach((t) => map.set(t.id.toUpperCase(), t));
    return map;
  }, [masterTests]);

  // Daftar unit unik dari Master_Pegawai
  const unitOptions = useMemo(() => {
    const set = new Set<string>();
    pegawaiList.forEach((p) => {
      if (p.unit.trim()) set.add(p.unit.trim());
    });
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'id'));
  }, [pegawaiList]);

  // Gabungkan daftar Pegawai + cleansing CSV + Log_Pengawasan real-time
  const pegawaiRows = useMemo<PegawaiReportRow[]>(() => {
    const logsByName = new Map<string, AdminLogEntry[]>();
    const allLogs = laporan?.logs ?? [];

    for (const log of allLogs) {
      const isCalon =
        log.tipe.toLowerCase().includes('calon') || log.token.length > 0;
      if (isCalon) continue;
      const key = normalizeNameKey(log.nama);
      const list = logsByName.get(key) ?? [];
      list.push(log);
      logsByName.set(key, list);
    }

    const totalCount = pegawaiTests.length;
    const validPegawaiTestIds = new Set(pegawaiTests.map((t) => t.id.toUpperCase()));

    return pegawaiList.map((p) => {
      const cleansingArr = getCompletedPegawaiTestIdsFromCleansing(
        cleansingLookup,
        p.nama,
        masterTests
      );
      const cleansingIds = new Set(
        cleansingArr.map((id) => id.toUpperCase()).filter((id) => validPegawaiTestIds.has(id))
      );

      const userLogs = logsByName.get(normalizeNameKey(p.nama)) ?? [];
      const portalLogByTest = new Map<string, AdminLogEntry>();
      let totalViolations = 0;
      let lastActivity = '';

      for (const entry of userLogs) {
        const testId = entry.id_tes.toUpperCase();
        if (!portalLogByTest.has(testId)) {
          portalLogByTest.set(testId, entry);
        }
        totalViolations += entry.total_pelanggaran;
        if (entry.waktu && entry.waktu > lastActivity) {
          lastActivity = entry.waktu;
        }
      }

      const completedIds = new Set<string>(cleansingIds);
      portalLogByTest.forEach((_val, testId) => {
        if (validPegawaiTestIds.has(testId)) {
          completedIds.add(testId);
        }
      });

      const completedCount = completedIds.size;
      const percent =
        totalCount > 0 ? Math.round((completedCount / totalCount) * 100) : 0;
      const status: 'complete' | 'partial' | 'none' =
        totalCount > 0 && completedCount >= totalCount
          ? 'complete'
          : completedCount > 0
            ? 'partial'
            : 'none';

      return {
        nama: p.nama,
        unit: p.unit || 'Tanpa Unit',
        completedIds,
        cleansingIds,
        portalLogByTest,
        logs: userLogs,
        completedCount,
        totalCount,
        percent,
        status,
        totalViolations,
        lastActivity,
      };
    });
  }, [pegawaiList, pegawaiTests, cleansingLookup, masterTests, laporan]);

  // Gabungkan Token_Calon + Log_Pengawasan (berdasarkan token)
  const calonRows = useMemo<CalonReportRow[]>(() => {
    const tokens: AdminCalonTokenEntry[] = laporan?.calon_tokens ?? [];
    const logs = laporan?.logs ?? [];
    const logsByToken = new Map<string, AdminLogEntry[]>();

    for (const entry of logs) {
      const tok = entry.token.trim().toUpperCase();
      if (!tok) continue;
      const list = logsByToken.get(tok) ?? [];
      list.push(entry);
      logsByToken.set(tok, list);
    }

    const mapped = tokens.map((item) => {
      const tok = item.token.toUpperCase();
      const userLogs = logsByToken.get(tok) ?? [];
      const logByTest = new Map<string, AdminLogEntry>();
      let totalViolations = 0;
      let lastActivity = '';

      for (const entry of userLogs) {
        const testId = entry.id_tes.toUpperCase();
        if (!logByTest.has(testId)) {
          logByTest.set(testId, entry);
        }
        totalViolations += entry.total_pelanggaran;
        if (entry.waktu && entry.waktu > lastActivity) {
          lastActivity = entry.waktu;
        }
      }

      const assignedIds =
        item.tes_ditugaskan.length > 0
          ? item.tes_ditugaskan
          : masterTests
              .filter((t) => {
                const tg = t.target.toLowerCase();
                return tg === '' || tg === 'semua' || tg.includes('calon');
              })
              .map((t) => t.id.toUpperCase());

      const assignedTests: MasterTest[] = assignedIds.map((id) => {
        const found = masterTestById.get(id.toUpperCase());
        return (
          found ?? {
            id: id.toUpperCase(),
            nama: `Tes ${id.toUpperCase()}`,
            link: '',
            durasi: 30,
            target: 'Calon Pegawai',
          }
        );
      });

      const assignedSet = new Set(assignedTests.map((t) => t.id.toUpperCase()));
      const completedIds = new Set<string>();
      logByTest.forEach((_v, testId) => {
        if (assignedSet.has(testId)) {
          completedIds.add(testId);
        }
      });

      const completedCount = completedIds.size;
      const totalCount = assignedTests.length;
      const percent =
        totalCount > 0 ? Math.round((completedCount / totalCount) * 100) : 0;
      const status: 'complete' | 'partial' | 'none' =
        totalCount > 0 && completedCount >= totalCount
          ? 'complete'
          : completedCount > 0
            ? 'partial'
            : 'none';

      return {
        token: tok,
        nama: item.nama_calon || 'Calon Pegawai',
        posisi: item.posisi || '-',
        statusToken: item.status || 'Aktif',
        waktuDibuat: item.waktu_dibuat || '-',
        adminPembuat: item.admin_pembuat || '-',
        assignedTests,
        completedIds,
        logByTest,
        logs: userLogs,
        completedCount,
        totalCount,
        percent,
        status,
        totalViolations,
        lastActivity,
      };
    });

    // Tampilkan token terbaru di atas
    return mapped.reverse();
  }, [laporan, masterTests, masterTestById]);

  // Statistik KPI utama
  const stats = useMemo(() => {
    const pegawaiComplete = pegawaiRows.filter((r) => r.status === 'complete').length;
    const pegawaiPartial = pegawaiRows.filter((r) => r.status === 'partial').length;
    const pegawaiNone = pegawaiRows.filter((r) => r.status === 'none').length;
    const pegawaiTotal = pegawaiRows.length;
    const pegawaiCompletePct =
      pegawaiTotal > 0 ? Math.round((pegawaiComplete / pegawaiTotal) * 100) : 0;

    const calonComplete = calonRows.filter((r) => r.status === 'complete').length;
    const calonPartial = calonRows.filter((r) => r.status === 'partial').length;
    const calonTotal = calonRows.length;

    const allLogs = laporan?.logs ?? [];
    const logsWithViolations = allLogs.filter(
      (l) => l.total_pelanggaran > 0 || l.pindah_tab > 0 || l.toleh_wajah > 0
    ).length;

    return {
      pegawaiComplete,
      pegawaiPartial,
      pegawaiNone,
      pegawaiTotal,
      pegawaiCompletePct,
      calonComplete,
      calonPartial,
      calonTotal,
      totalLogs: allLogs.length,
      logsWithViolations,
    };
  }, [pegawaiRows, calonRows, laporan]);

  // Filter rows
  const filteredPegawaiRows = useMemo(() => {
    const q = pegawaiSearch.trim().toLowerCase();
    return pegawaiRows.filter((row) => {
      if (unitFilter !== 'ALL' && row.unit !== unitFilter) return false;
      if (pegawaiStatusFilter !== 'all' && row.status !== pegawaiStatusFilter) {
        return false;
      }
      if (q) {
        return (
          row.nama.toLowerCase().includes(q) ||
          row.unit.toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [pegawaiRows, pegawaiSearch, unitFilter, pegawaiStatusFilter]);

  const filteredCalonRows = useMemo(() => {
    const q = calonSearch.trim().toLowerCase();
    return calonRows.filter((row) => {
      if (calonStatusFilter !== 'all' && row.status !== calonStatusFilter) {
        return false;
      }
      if (q) {
        return (
          row.nama.toLowerCase().includes(q) ||
          row.posisi.toLowerCase().includes(q) ||
          row.token.toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [calonRows, calonSearch, calonStatusFilter]);

  const filteredLogs = useMemo(() => {
    const q = logSearch.trim().toLowerCase();
    const list = [...(laporan?.logs ?? [])].reverse();
    return list.filter((entry) => {
      if (logTypeFilter !== 'all') {
        const isCalon =
          entry.tipe.toLowerCase().includes('calon') || entry.token.length > 0;
        if (logTypeFilter === 'Calon Pegawai' && !isCalon) return false;
        if (logTypeFilter === 'Pegawai' && isCalon) return false;
      }
      if (
        logViolationOnly &&
        entry.total_pelanggaran === 0 &&
        entry.pindah_tab === 0 &&
        entry.toleh_wajah === 0
      ) {
        return false;
      }
      if (q) {
        return (
          entry.nama.toLowerCase().includes(q) ||
          entry.id_tes.toLowerCase().includes(q) ||
          entry.nama_tes.toLowerCase().includes(q) ||
          entry.token.toLowerCase().includes(q) ||
          entry.rincian_pelanggaran.toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [laporan, logSearch, logTypeFilter, logViolationOnly]);

  // Ekspor CSV sesuai tab & filter aktif
  const handleExportCsv = () => {
    const stamp = formatDateStamp();

    if (activeSection === 'pegawai') {
      const headers = [
        'Nama Pegawai',
        'Unit',
        'Tes Selesai',
        'Total Tes',
        'Persentase (%)',
        'Status',
        ...pegawaiTests.map((t) => `${t.id} - ${t.nama}`),
        'Total Pelanggaran',
      ];
      const rows = filteredPegawaiRows.map((row) => [
        row.nama,
        row.unit,
        row.completedCount,
        row.totalCount,
        row.percent,
        row.status === 'complete'
          ? 'Selesai Lengkap'
          : row.status === 'partial'
            ? 'Sebagian'
            : 'Belum Mulai',
        ...pegawaiTests.map((t) =>
          row.completedIds.has(t.id.toUpperCase()) ? 'Sudah' : 'Belum'
        ),
        row.totalViolations,
      ]);
      triggerCsvDownload(`laporan_asesmen_pegawai_${stamp}.csv`, headers, rows);
      return;
    }

    if (activeSection === 'calon') {
      const headers = [
        'Nama Calon Pegawai',
        'Posisi Dilamar',
        'Token',
        'Tes Selesai',
        'Total Tes Ditugaskan',
        'Persentase (%)',
        'Status',
        'Total Pelanggaran',
        'Waktu Dibuat',
        'Admin Pembuat',
      ];
      const rows = filteredCalonRows.map((row) => [
        row.nama,
        row.posisi,
        row.token,
        row.completedCount,
        row.totalCount,
        row.percent,
        row.status === 'complete'
          ? 'Selesai Lengkap'
          : row.status === 'partial'
            ? 'Dalam Proses'
            : 'Belum Mulai',
        row.totalViolations,
        row.waktuDibuat,
        row.adminPembuat,
      ]);
      triggerCsvDownload(`laporan_asesmen_calon_pegawai_${stamp}.csv`, headers, rows);
      return;
    }

    const headers = [
      'Waktu',
      'Tipe',
      'Nama Peserta',
      'Token',
      'ID Tes',
      'Nama Tes',
      'Pindah Tab',
      'Toleh/Wajah',
      'Total Pelanggaran',
      'Rincian Pelanggaran',
      'Link Bukti Drive',
    ];
    const rows = filteredLogs.map((log) => [
      log.waktu,
      log.tipe,
      log.nama,
      log.token || '-',
      log.id_tes,
      log.nama_tes,
      log.pindah_tab,
      log.toleh_wajah,
      log.total_pelanggaran,
      log.rincian_pelanggaran || '-',
      log.link_bukti || '-',
    ]);
    triggerCsvDownload(`log_pengawasan_asesmen_${stamp}.csv`, headers, rows);
  };

  const formattedLastSync = useMemo(() => {
    if (!laporan?.fetchedAt) return 'Memuat...';
    try {
      return new Date(laporan.fetchedAt).toLocaleTimeString('id-ID', {
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
        hour12: false,
      });
    } catch {
      return '-';
    }
  }, [laporan]);

  return (
    <div className="min-h-dvh bg-slate-100/70 flex flex-col">
      {/* 3-Zone Sticky Top Bar */}
      <header className="sticky top-0 z-20 bg-white/95 backdrop-blur-md border-b border-slate-200">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-14 sm:h-16 flex items-center justify-between gap-4 sm:gap-8">
          {/* Zone 1: Single-line Brand Wordmark */}
          <span className="text-sm sm:text-base font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0">
            Admin Asesmen SDM
          </span>

          {/* Zone 2: Clean Single-Line Text Navigation Links (Desktop & Tablet) */}
          <nav
            className="hidden md:flex items-center gap-7 text-sm font-medium"
            aria-label="Navigasi laporan admin"
          >
            <button
              type="button"
              onClick={() => setActiveSection('pegawai')}
              className={`h-16 inline-flex items-center border-b-2 transition-colors whitespace-nowrap shrink-0 ${
                activeSection === 'pegawai'
                  ? 'border-emerald-700 text-emerald-800 font-semibold'
                  : 'border-transparent text-slate-600 hover:text-slate-900'
              }`}
            >
              Pegawai ({pegawaiRows.length})
            </button>
            <button
              type="button"
              onClick={() => setActiveSection('calon')}
              className={`h-16 inline-flex items-center border-b-2 transition-colors whitespace-nowrap shrink-0 ${
                activeSection === 'calon'
                  ? 'border-emerald-700 text-emerald-800 font-semibold'
                  : 'border-transparent text-slate-600 hover:text-slate-900'
              }`}
            >
              Calon Pegawai ({calonRows.length})
            </button>
            <button
              type="button"
              onClick={() => setActiveSection('log')}
              className={`h-16 inline-flex items-center border-b-2 transition-colors whitespace-nowrap shrink-0 ${
                activeSection === 'log'
                  ? 'border-emerald-700 text-emerald-800 font-semibold'
                  : 'border-transparent text-slate-600 hover:text-slate-900'
              }`}
            >
              Riwayat Pengawasan ({stats.totalLogs})
            </button>
          </nav>

          {/* Zone 3: Single Primary Action */}
          <button
            type="button"
            onClick={onBackToLobby}
            className="min-h-[40px] inline-flex items-center gap-2 rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-xs sm:text-sm font-medium text-slate-700 hover:bg-slate-100 hover:text-slate-900 transition-colors whitespace-nowrap shrink-0"
          >
            <ArrowLeft className="h-4 w-4" />
            <span>Kembali ke Lobby</span>
          </button>
        </div>
      </header>

      {/* Main Content Workspace */}
      <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 lg:px-8 py-5 sm:py-8 space-y-6">
        {/* Page Heading + Workspace Toolbar */}
        <section className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
          <div className="space-y-1">
            <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-slate-900">
              Ringkasan &amp; Laporan Asesmen
            </h1>
            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs sm:text-sm text-slate-500">
              <span>Admin: {session.nama}</span>
              <span aria-hidden="true">·</span>
              <span className="font-mono tabular-nums">
                Pembaruan {formattedLastSync}
              </span>
              {laporan?.isLiveFromGas && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="text-emerald-700 font-medium">
                    Terhubung ke Spreadsheet
                  </span>
                </>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={handleExportCsv}
              className="min-h-[42px] inline-flex items-center justify-center gap-2 rounded-xl border border-slate-300 bg-white px-4 py-2 text-xs sm:text-sm font-medium text-slate-700 hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0"
            >
              <Download className="h-4 w-4" />
              Unduh CSV
            </button>

            <button
              type="button"
              disabled={isLoading}
              onClick={loadLaporan}
              className="min-h-[42px] inline-flex items-center justify-center gap-2 rounded-xl border border-slate-300 bg-white px-4 py-2 text-xs sm:text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-60 transition-colors whitespace-nowrap shrink-0"
            >
              <RefreshCw
                className={`h-4 w-4 ${isLoading ? 'animate-spin' : ''}`}
              />
              {isLoading ? 'Memuat...' : 'Segarkan'}
            </button>

            <button
              type="button"
              onClick={() => setIsUnlockPinModalOpen(true)}
              className="min-h-[42px] inline-flex items-center justify-center gap-2 rounded-xl border border-amber-300 bg-amber-50 px-4 py-2 text-xs sm:text-sm font-semibold text-amber-900 hover:bg-amber-100 transition-colors whitespace-nowrap shrink-0"
            >
              <LockOpen className="h-4 w-4" />
              PIN Buka Kunci
            </button>

            <button
              type="button"
              onClick={() => setIsTokenModalOpen(true)}
              className="min-h-[42px] inline-flex items-center justify-center gap-2 rounded-xl bg-emerald-700 px-4 py-2 text-xs sm:text-sm font-semibold text-white hover:bg-emerald-800 active:scale-[0.99] transition-all whitespace-nowrap shrink-0"
            >
              <Plus className="h-4 w-4" />
              Buat Token Calon
            </button>
          </div>
        </section>

        {/* Mobile Section Switcher (Hidden on md+) */}
        <div
          className="md:hidden grid grid-cols-3 gap-1 rounded-xl bg-slate-200/80 p-1"
          role="tablist"
          aria-label="Pilih tab laporan"
        >
          <button
            type="button"
            role="tab"
            aria-selected={activeSection === 'pegawai'}
            onClick={() => setActiveSection('pegawai')}
            className={`min-h-[42px] rounded-lg px-2 py-2 text-xs font-semibold transition-all whitespace-nowrap ${
              activeSection === 'pegawai'
                ? 'bg-white text-emerald-800 shadow-xs'
                : 'text-slate-600'
            }`}
          >
            Pegawai ({pegawaiRows.length})
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeSection === 'calon'}
            onClick={() => setActiveSection('calon')}
            className={`min-h-[42px] rounded-lg px-2 py-2 text-xs font-semibold transition-all whitespace-nowrap ${
              activeSection === 'calon'
                ? 'bg-white text-emerald-800 shadow-xs'
                : 'text-slate-600'
            }`}
          >
            Calon ({calonRows.length})
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeSection === 'log'}
            onClick={() => setActiveSection('log')}
            className={`min-h-[42px] rounded-lg px-2 py-2 text-xs font-semibold transition-all whitespace-nowrap ${
              activeSection === 'log'
                ? 'bg-white text-emerald-800 shadow-xs'
                : 'text-slate-600'
            }`}
          >
            Log ({stats.totalLogs})
          </button>
        </div>

        {/* GAS Sync Notice or Error Banner */}
        {loadError && (
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-xl border border-red-200 bg-red-50 px-4 py-3.5 text-sm text-red-800">
            <div className="flex items-start gap-2.5">
              <AlertCircle className="h-4 w-4 shrink-0 mt-0.5 text-red-600" />
              <span>{loadError}</span>
            </div>
            <button
              type="button"
              onClick={loadLaporan}
              className="min-h-[38px] rounded-lg border border-red-300 bg-white px-3.5 py-1.5 text-xs font-semibold text-red-700 hover:bg-red-50 whitespace-nowrap shrink-0"
            >
              Coba Lagi
            </button>
          </div>
        )}

        {laporan?.needsGasUpdate && (
          <div className="flex items-start gap-3 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3.5 text-sm text-amber-950">
            <AlertTriangle className="h-4 w-4 text-amber-600 shrink-0 mt-0.5" />
            <p className="leading-relaxed">
              {laporan.notice}
            </p>
          </div>
        )}

        {/* Full-Width 4-Column Flat KPI Summary Strip */}
        <section
          aria-label="Ringkasan capaian asesmen"
          className="grid grid-cols-2 lg:grid-cols-4 rounded-2xl border border-slate-200 bg-white divide-y lg:divide-y-0 divide-x divide-slate-200 overflow-hidden"
        >
          <div className="p-4 sm:p-5 space-y-1.5">
            <p className="text-xs font-medium text-slate-500">
              Pegawai Tuntas
            </p>
            <p className="font-mono text-2xl sm:text-3xl font-bold text-slate-900 tabular-nums">
              {stats.pegawaiComplete}
              <span className="text-base font-normal text-slate-400">
                /{stats.pegawaiTotal}
              </span>
            </p>
            <p className="text-xs text-emerald-700 font-medium tabular-nums">
              {stats.pegawaiCompletePct}% menyelesaikan semua modul
            </p>
          </div>

          <div className="p-4 sm:p-5 space-y-1.5">
            <p className="text-xs font-medium text-slate-500">
              Pegawai Belum Tuntas
            </p>
            <p className="font-mono text-2xl sm:text-3xl font-bold text-slate-900 tabular-nums">
              {stats.pegawaiPartial + stats.pegawaiNone}
            </p>
            <p className="text-xs text-slate-500 tabular-nums">
              {stats.pegawaiPartial} sebagian · {stats.pegawaiNone} belum mulai
            </p>
          </div>

          <div className="p-4 sm:p-5 space-y-1.5">
            <p className="text-xs font-medium text-slate-500">
              Calon Pegawai
            </p>
            <p className="font-mono text-2xl sm:text-3xl font-bold text-slate-900 tabular-nums">
              {stats.calonComplete}
              <span className="text-base font-normal text-slate-400">
                /{stats.calonTotal}
              </span>
            </p>
            <p className="text-xs text-slate-500 tabular-nums">
              {stats.calonTotal === 0
                ? 'Belum ada token tercatat'
                : `${stats.calonComplete} tuntas · ${stats.calonPartial} berjalan`}
            </p>
          </div>

          <div className="p-4 sm:p-5 space-y-1.5">
            <p className="text-xs font-medium text-slate-500">
              Log Pengawasan
            </p>
            <p className="font-mono text-2xl sm:text-3xl font-bold text-slate-900 tabular-nums">
              {stats.totalLogs}
            </p>
            <p
              className={`text-xs font-medium tabular-nums ${
                stats.logsWithViolations > 0
                  ? 'text-amber-700'
                  : 'text-slate-500'
              }`}
            >
              {stats.logsWithViolations} sesi tercatat pelanggaran
            </p>
          </div>
        </section>

        {/* ===================== TAB 1: LAPORAN PEGAWAI ===================== */}
        {activeSection === 'pegawai' && (
          <section className="rounded-2xl border border-slate-200 bg-white overflow-hidden">
            {/* Filter Toolbar */}
            <div className="p-4 sm:p-5 border-b border-slate-200 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
              <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5 flex-1">
                <div className="relative flex-1 max-w-md">
                  <Search className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
                  <input
                    type="text"
                    value={pegawaiSearch}
                    onChange={(e) => setPegawaiSearch(e.target.value)}
                    placeholder="Cari nama pegawai atau unit..."
                    className="w-full min-h-[44px] rounded-xl border border-slate-300 bg-white pl-10 pr-9 py-2 text-base sm:text-sm text-slate-900 placeholder:text-slate-400 focus:border-emerald-600 focus:outline-none focus:ring-2 focus:ring-emerald-600/20"
                  />
                  {pegawaiSearch && (
                    <button
                      type="button"
                      onClick={() => setPegawaiSearch('')}
                      className="absolute right-2 top-1/2 -translate-y-1/2 h-8 w-8 flex items-center justify-center rounded-lg text-slate-400 hover:text-slate-700"
                      aria-label="Hapus pencarian"
                    >
                      <X className="h-4 w-4" />
                    </button>
                  )}
                </div>

                <select
                  value={unitFilter}
                  onChange={(e) => setUnitFilter(e.target.value)}
                  aria-label="Filter unit kerja"
                  className="min-h-[44px] rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-base sm:text-sm text-slate-800 focus:border-emerald-600 focus:outline-none focus:ring-2 focus:ring-emerald-600/20"
                >
                  <option value="ALL">Semua Unit ({unitOptions.length})</option>
                  {unitOptions.map((unit) => (
                    <option key={unit} value={unit}>
                      {unit}
                    </option>
                  ))}
                </select>
              </div>

              {/* Status Segmented Control */}
              <div className="flex items-center gap-1 p-1 rounded-xl bg-slate-100 overflow-x-auto">
                {(
                  [
                    { id: 'all', label: 'Semua' },
                    { id: 'complete', label: 'Tuntas' },
                    { id: 'partial', label: 'Sebagian' },
                    { id: 'none', label: 'Belum' },
                  ] as const
                ).map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setPegawaiStatusFilter(item.id)}
                    className={`min-h-[36px] px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                      pegawaiStatusFilter === item.id
                        ? 'bg-white text-slate-900 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {item.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Result Counter */}
            <div className="px-4 sm:px-5 py-2.5 bg-slate-50/70 border-b border-slate-200 flex items-center justify-between text-xs text-slate-500">
              <span className="tabular-nums">
                Menampilkan <strong className="text-slate-800">{filteredPegawaiRows.length}</strong> dari {pegawaiRows.length} pegawai
              </span>
              <span className="hidden sm:inline">
                Klik baris untuk melihat rincian modul &amp; bukti pengawasan
              </span>
            </div>

            {filteredPegawaiRows.length === 0 ? (
              <div className="p-10 text-center space-y-2">
                <Users className="h-8 w-8 text-slate-400 mx-auto" />
                <p className="text-sm font-semibold text-slate-800">
                  Tidak ada pegawai yang sesuai filter
                </p>
                <p className="text-xs text-slate-500">
                  Ubah kata kunci pencarian, pilihan unit, atau status penyelesaian.
                </p>
              </div>
            ) : (
              <>
                {/* Desktop & Tablet Data Table */}
                <div className="hidden md:block overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="border-b border-slate-200 bg-slate-50/60 text-xs font-semibold text-slate-600">
                        <th className="py-3 pl-5 pr-3">Nama Pegawai</th>
                        <th className="py-3 px-3">Unit</th>
                        <th className="py-3 px-3">Progres</th>
                        <th className="py-3 px-3">Status</th>
                        {pegawaiTests.map((t) => (
                          <th
                            key={t.id}
                            className="py-3 px-2 text-center font-mono"
                            title={t.nama}
                          >
                            {t.id}
                          </th>
                        ))}
                        <th className="py-3 pl-3 pr-5 text-right">Pelanggaran</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 text-sm">
                      {filteredPegawaiRows.map((row) => (
                        <tr
                          key={`${row.nama}-${row.unit}`}
                          onClick={() => setSelectedPegawaiDetail(row)}
                          className="hover:bg-slate-50/90 cursor-pointer transition-colors"
                        >
                          <td className="py-3 pl-5 pr-3 font-medium text-slate-900">
                            {row.nama}
                          </td>
                          <td className="py-3 px-3 text-xs text-slate-600 whitespace-nowrap">
                            {row.unit}
                          </td>
                          <td className="py-3 px-3 whitespace-nowrap">
                            <div className="flex items-center gap-2.5">
                              <div className="w-16 h-1.5 rounded-full bg-slate-100 overflow-hidden">
                                <div
                                  className={`h-full rounded-full ${
                                    row.status === 'complete'
                                      ? 'bg-emerald-600'
                                      : row.status === 'partial'
                                        ? 'bg-amber-500'
                                        : 'bg-slate-300'
                                  }`}
                                  style={{ width: `${row.percent}%` }}
                                />
                              </div>
                              <span className="font-mono text-xs text-slate-700 tabular-nums">
                                {row.completedCount}/{row.totalCount}
                              </span>
                            </div>
                          </td>
                          <td className="py-3 px-3 whitespace-nowrap text-xs font-semibold">
                            {row.status === 'complete' ? (
                              <span className="inline-flex items-center gap-1 text-emerald-700">
                                <CheckCircle2 className="h-3.5 w-3.5" />
                                Tuntas
                              </span>
                            ) : row.status === 'partial' ? (
                              <span className="inline-flex items-center gap-1 text-amber-700">
                                <Clock className="h-3.5 w-3.5" />
                                Sebagian
                              </span>
                            ) : (
                              <span className="text-slate-500 font-medium">
                                Belum Mulai
                              </span>
                            )}
                          </td>
                          {pegawaiTests.map((t) => {
                            const isDone = row.completedIds.has(t.id.toUpperCase());
                            return (
                              <td
                                key={t.id}
                                className="py-3 px-2 text-center"
                                title={`${t.id} ${t.nama}: ${isDone ? 'Sudah' : 'Belum'}`}
                              >
                                {isDone ? (
                                  <Check className="h-4 w-4 text-emerald-600 mx-auto" />
                                ) : (
                                  <Minus className="h-3.5 w-3.5 text-slate-300 mx-auto" />
                                )}
                              </td>
                            );
                          })}
                          <td className="py-3 pl-3 pr-5 text-right font-mono text-xs tabular-nums">
                            {row.totalViolations > 0 ? (
                              <span className="font-semibold text-amber-700">
                                {row.totalViolations}
                              </span>
                            ) : (
                              <span className="text-slate-400">0</span>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                {/* Mobile HP List */}
                <div className="md:hidden divide-y divide-slate-200">
                  {filteredPegawaiRows.map((row) => (
                    <button
                      key={`${row.nama}-${row.unit}`}
                      type="button"
                      onClick={() => setSelectedPegawaiDetail(row)}
                      className="w-full text-left p-4 hover:bg-slate-50 transition-colors space-y-2"
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <p className="text-sm font-semibold text-slate-900 truncate">
                            {row.nama}
                          </p>
                          <p className="text-xs text-slate-500">
                            {row.unit}
                            {row.totalViolations > 0
                              ? ` · ${row.totalViolations} pelanggaran`
                              : ''}
                          </p>
                        </div>
                        <span
                          className={`text-xs font-semibold shrink-0 tabular-nums ${
                            row.status === 'complete'
                              ? 'text-emerald-700'
                              : row.status === 'partial'
                                ? 'text-amber-700'
                                : 'text-slate-500'
                          }`}
                        >
                          {row.completedCount}/{row.totalCount}
                        </span>
                      </div>
                      <div className="w-full h-1.5 rounded-full bg-slate-100 overflow-hidden">
                        <div
                          className={`h-full rounded-full ${
                            row.status === 'complete'
                              ? 'bg-emerald-600'
                              : row.status === 'partial'
                                ? 'bg-amber-500'
                                : 'bg-slate-300'
                          }`}
                          style={{ width: `${row.percent}%` }}
                        />
                      </div>
                    </button>
                  ))}
                </div>
              </>
            )}
          </section>
        )}

        {/* =================== TAB 2: LAPORAN CALON PEGAWAI =================== */}
        {activeSection === 'calon' && (
          <section className="rounded-2xl border border-slate-200 bg-white overflow-hidden">
            {/* Filter Toolbar */}
            <div className="p-4 sm:p-5 border-b border-slate-200 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
              <div className="relative flex-1 max-w-md">
                <Search className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
                <input
                  type="text"
                  value={calonSearch}
                  onChange={(e) => setCalonSearch(e.target.value)}
                  placeholder="Cari nama calon, posisi, atau kode token..."
                  className="w-full min-h-[44px] rounded-xl border border-slate-300 bg-white pl-10 pr-9 py-2 text-base sm:text-sm text-slate-900 placeholder:text-slate-400 focus:border-emerald-600 focus:outline-none focus:ring-2 focus:ring-emerald-600/20"
                />
                {calonSearch && (
                  <button
                    type="button"
                    onClick={() => setCalonSearch('')}
                    className="absolute right-2 top-1/2 -translate-y-1/2 h-8 w-8 flex items-center justify-center rounded-lg text-slate-400 hover:text-slate-700"
                    aria-label="Hapus pencarian"
                  >
                    <X className="h-4 w-4" />
                  </button>
                )}
              </div>

              <div className="flex items-center gap-1 p-1 rounded-xl bg-slate-100 overflow-x-auto">
                {(
                  [
                    { id: 'all', label: 'Semua' },
                    { id: 'complete', label: 'Tuntas' },
                    { id: 'partial', label: 'Dalam Proses' },
                    { id: 'none', label: 'Belum Mulai' },
                  ] as const
                ).map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setCalonStatusFilter(item.id)}
                    className={`min-h-[36px] px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                      calonStatusFilter === item.id
                        ? 'bg-white text-slate-900 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {item.label}
                  </button>
                ))}
              </div>
            </div>

            {isLoading && !laporan ? (
              <div className="p-6 space-y-3">
                {[1, 2, 3, 4].map((n) => (
                  <div
                    key={n}
                    className="h-11 rounded-lg bg-slate-100 animate-pulse"
                  />
                ))}
              </div>
            ) : filteredCalonRows.length === 0 ? (
              <div className="p-10 text-center space-y-3">
                <UserCheck className="h-8 w-8 text-slate-400 mx-auto" />
                <div className="space-y-1">
                  <p className="text-sm font-semibold text-slate-800">
                    {calonRows.length === 0
                      ? 'Belum Ada Data Calon Pegawai'
                      : 'Tidak Ada Calon Pegawai Sesuai Filter'}
                  </p>
                  <p className="text-xs text-slate-500 max-w-md mx-auto">
                    {calonRows.length === 0
                      ? 'Buat token ujian baru untuk calon pegawai atau pastikan kode Apps Script terbaru sudah diterapkan agar sheet Token_Calon terbaca.'
                      : 'Coba ubah kata kunci pencarian atau filter status.'}
                  </p>
                </div>
                {calonRows.length === 0 && (
                  <button
                    type="button"
                    onClick={() => setIsTokenModalOpen(true)}
                    className="min-h-[42px] inline-flex items-center gap-2 rounded-xl bg-emerald-700 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-800 transition-colors"
                  >
                    <Plus className="h-4 w-4" />
                    Buat Token Calon Pertama
                  </button>
                )}
              </div>
            ) : (
              <>
                {/* Desktop & Tablet Table */}
                <div className="hidden md:block overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="border-b border-slate-200 bg-slate-50/60 text-xs font-semibold text-slate-600">
                        <th className="py-3 pl-5 pr-3">Calon Pegawai</th>
                        <th className="py-3 px-3">Posisi Dilamar</th>
                        <th className="py-3 px-3">Token</th>
                        <th className="py-3 px-3">Progres</th>
                        <th className="py-3 px-3">Status</th>
                        <th className="py-3 px-3 text-right">Pelanggaran</th>
                        <th className="py-3 pl-3 pr-5 text-right">Dibuat</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 text-sm">
                      {filteredCalonRows.map((row) => (
                        <tr
                          key={row.token}
                          onClick={() => setSelectedCalonDetail(row)}
                          className="hover:bg-slate-50/90 cursor-pointer transition-colors"
                        >
                          <td className="py-3 pl-5 pr-3 font-medium text-slate-900">
                            {row.nama}
                          </td>
                          <td className="py-3 px-3 text-xs text-slate-600">
                            {row.posisi}
                          </td>
                          <td className="py-3 px-3 font-mono text-xs font-semibold text-emerald-800 whitespace-nowrap">
                            {row.token}
                          </td>
                          <td className="py-3 px-3 whitespace-nowrap">
                            <div className="flex items-center gap-2.5">
                              <div className="w-16 h-1.5 rounded-full bg-slate-100 overflow-hidden">
                                <div
                                  className={`h-full rounded-full ${
                                    row.status === 'complete'
                                      ? 'bg-emerald-600'
                                      : row.status === 'partial'
                                        ? 'bg-amber-500'
                                        : 'bg-slate-300'
                                  }`}
                                  style={{ width: `${row.percent}%` }}
                                />
                              </div>
                              <span className="font-mono text-xs text-slate-700 tabular-nums">
                                {row.completedCount}/{row.totalCount}
                              </span>
                            </div>
                          </td>
                          <td className="py-3 px-3 whitespace-nowrap text-xs font-semibold">
                            {row.status === 'complete' ? (
                              <span className="inline-flex items-center gap-1 text-emerald-700">
                                <CheckCircle2 className="h-3.5 w-3.5" />
                                Tuntas
                              </span>
                            ) : row.status === 'partial' ? (
                              <span className="inline-flex items-center gap-1 text-amber-700">
                                <Clock className="h-3.5 w-3.5" />
                                Dalam Proses
                              </span>
                            ) : (
                              <span className="text-slate-500 font-medium">
                                Belum Mulai
                              </span>
                            )}
                          </td>
                          <td className="py-3 px-3 text-right font-mono text-xs tabular-nums">
                            {row.totalViolations > 0 ? (
                              <span className="font-semibold text-amber-700">
                                {row.totalViolations}
                              </span>
                            ) : (
                              <span className="text-slate-400">0</span>
                            )}
                          </td>
                          <td className="py-3 pl-3 pr-5 text-right font-mono text-xs text-slate-500 whitespace-nowrap tabular-nums">
                            {row.waktuDibuat}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                {/* Mobile List */}
                <div className="md:hidden divide-y divide-slate-200">
                  {filteredCalonRows.map((row) => (
                    <button
                      key={row.token}
                      type="button"
                      onClick={() => setSelectedCalonDetail(row)}
                      className="w-full text-left p-4 hover:bg-slate-50 transition-colors space-y-2"
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <p className="text-sm font-semibold text-slate-900 truncate">
                            {row.nama}
                          </p>
                          <p className="text-xs text-slate-500">
                            {row.posisi} ·{' '}
                            <span className="font-mono text-emerald-800 font-semibold">
                              {row.token}
                            </span>
                          </p>
                        </div>
                        <span
                          className={`text-xs font-semibold shrink-0 tabular-nums ${
                            row.status === 'complete'
                              ? 'text-emerald-700'
                              : row.status === 'partial'
                                ? 'text-amber-700'
                                : 'text-slate-500'
                          }`}
                        >
                          {row.completedCount}/{row.totalCount}
                        </span>
                      </div>
                      <div className="w-full h-1.5 rounded-full bg-slate-100 overflow-hidden">
                        <div
                          className={`h-full rounded-full ${
                            row.status === 'complete'
                              ? 'bg-emerald-600'
                              : row.status === 'partial'
                                ? 'bg-amber-500'
                                : 'bg-slate-300'
                          }`}
                          style={{ width: `${row.percent}%` }}
                        />
                      </div>
                    </button>
                  ))}
                </div>
              </>
            )}
          </section>
        )}

        {/* ================== TAB 3: RIWAYAT LOG PENGAWASAN ================== */}
        {activeSection === 'log' && (
          <section className="rounded-2xl border border-slate-200 bg-white overflow-hidden">
            {/* Filter Toolbar */}
            <div className="p-4 sm:p-5 border-b border-slate-200 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
              <div className="relative flex-1 max-w-md">
                <Search className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
                <input
                  type="text"
                  value={logSearch}
                  onChange={(e) => setLogSearch(e.target.value)}
                  placeholder="Cari peserta, modul tes, token, atau rincian..."
                  className="w-full min-h-[44px] rounded-xl border border-slate-300 bg-white pl-10 pr-9 py-2 text-base sm:text-sm text-slate-900 placeholder:text-slate-400 focus:border-emerald-600 focus:outline-none focus:ring-2 focus:ring-emerald-600/20"
                />
                {logSearch && (
                  <button
                    type="button"
                    onClick={() => setLogSearch('')}
                    className="absolute right-2 top-1/2 -translate-y-1/2 h-8 w-8 flex items-center justify-center rounded-lg text-slate-400 hover:text-slate-700"
                    aria-label="Hapus pencarian"
                  >
                    <X className="h-4 w-4" />
                  </button>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2.5">
                <div className="flex items-center gap-1 p-1 rounded-xl bg-slate-100">
                  {(
                    [
                      { id: 'all', label: 'Semua' },
                      { id: 'Pegawai', label: 'Pegawai' },
                      { id: 'Calon Pegawai', label: 'Calon' },
                    ] as const
                  ).map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => setLogTypeFilter(item.id)}
                      className={`min-h-[36px] px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
                        logTypeFilter === item.id
                          ? 'bg-white text-slate-900 shadow-xs'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      {item.label}
                    </button>
                  ))}
                </div>

                <button
                  type="button"
                  onClick={() => setLogViolationOnly((v) => !v)}
                  className={`min-h-[42px] inline-flex items-center gap-1.5 rounded-xl border px-3.5 py-2 text-xs font-semibold transition-colors whitespace-nowrap ${
                    logViolationOnly
                      ? 'border-amber-300 bg-amber-50 text-amber-900'
                      : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  <ShieldAlert className="h-3.5 w-3.5" />
                  Hanya Ada Pelanggaran
                </button>
              </div>
            </div>

            {isLoading && !laporan ? (
              <div className="p-6 space-y-3">
                {[1, 2, 3, 4].map((n) => (
                  <div
                    key={n}
                    className="h-11 rounded-lg bg-slate-100 animate-pulse"
                  />
                ))}
              </div>
            ) : filteredLogs.length === 0 ? (
              <div className="p-10 text-center space-y-2">
                <FileSpreadsheet className="h-8 w-8 text-slate-400 mx-auto" />
                <p className="text-sm font-semibold text-slate-800">
                  Belum Ada Riwayat Log Pengawasan
                </p>
                <p className="text-xs text-slate-500 max-w-md mx-auto">
                  Log otomatis masuk di sini setiap kali peserta menyelesaikan modul tes beserta jumlah pelanggaran dan link foto bukti Google Drive.
                </p>
              </div>
            ) : (
              <>
                {/* Desktop & Tablet Log Table */}
                <div className="hidden md:block overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="border-b border-slate-200 bg-slate-50/60 text-xs font-semibold text-slate-600">
                        <th className="py-3 pl-5 pr-3">Waktu</th>
                        <th className="py-3 px-3">Peserta</th>
                        <th className="py-3 px-3">Modul Tes</th>
                        <th className="py-3 px-3 text-right">Tab/Total</th>
                        <th className="py-3 px-3 text-right">Toleh/Wajah</th>
                        <th className="py-3 px-3">Rincian</th>
                        <th className="py-3 pl-3 pr-5 text-right">Bukti Drive</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 text-sm">
                      {filteredLogs.map((log, idx) => {
                        const hasLink = /^https?:\/\//i.test(log.link_bukti);
                        const hasWarn =
                          log.total_pelanggaran > 0 ||
                          log.pindah_tab > 0 ||
                          log.toleh_wajah > 0;

                        return (
                          <tr
                            key={`${log.waktu}-${log.nama}-${log.id_tes}-${idx}`}
                            className="hover:bg-slate-50/90 transition-colors"
                          >
                            <td className="py-3 pl-5 pr-3 font-mono text-xs text-slate-600 whitespace-nowrap tabular-nums">
                              {log.waktu || '-'}
                            </td>
                            <td className="py-3 px-3">
                              <p className="font-medium text-slate-900">
                                {log.nama}
                              </p>
                              <p className="text-xs text-slate-500">
                                {log.tipe || 'Peserta'}
                                {log.token ? ` · ${log.token}` : ''}
                              </p>
                            </td>
                            <td className="py-3 px-3">
                              <span className="font-mono text-xs font-semibold text-emerald-800 mr-1.5">
                                {log.id_tes}
                              </span>
                              <span className="text-xs text-slate-700">
                                {log.nama_tes}
                              </span>
                            </td>
                            <td className="py-3 px-3 text-right font-mono text-xs tabular-nums">
                              <span
                                className={
                                  hasWarn
                                    ? 'font-semibold text-amber-700'
                                    : 'text-slate-500'
                                }
                              >
                                {log.pindah_tab}
                              </span>
                            </td>
                            <td className="py-3 px-3 text-right font-mono text-xs tabular-nums">
                              <span
                                className={
                                  log.toleh_wajah > 0
                                    ? 'font-semibold text-amber-700'
                                    : 'text-slate-500'
                                }
                              >
                                {log.toleh_wajah}
                              </span>
                            </td>
                            <td className="py-3 px-3 text-xs text-slate-600 max-w-xs truncate" title={log.rincian_pelanggaran}>
                              {log.rincian_pelanggaran && log.rincian_pelanggaran !== '-'
                                ? log.rincian_pelanggaran
                                : 'Tertib'}
                            </td>
                            <td className="py-3 pl-3 pr-5 text-right whitespace-nowrap">
                              {hasLink ? (
                                <a
                                  href={log.link_bukti}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700 hover:text-emerald-800 hover:underline"
                                >
                                  Buka Foto
                                  <ExternalLink className="h-3.5 w-3.5" />
                                </a>
                              ) : (
                                <span className="text-xs text-slate-400">–</span>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>

                {/* Mobile Log List */}
                <div className="md:hidden divide-y divide-slate-200">
                  {filteredLogs.map((log, idx) => {
                    const hasLink = /^https?:\/\//i.test(log.link_bukti);
                    return (
                      <div
                        key={`${log.waktu}-${log.nama}-${log.id_tes}-${idx}`}
                        className="p-4 space-y-2"
                      >
                        <div className="flex items-start justify-between gap-3">
                          <div className="min-w-0">
                            <p className="text-sm font-semibold text-slate-900 truncate">
                              {log.nama}
                            </p>
                            <p className="text-xs text-slate-500">
                              {log.id_tes} · {log.nama_tes}
                            </p>
                          </div>
                          <span className="font-mono text-[11px] text-slate-500 shrink-0 tabular-nums">
                            {log.waktu}
                          </span>
                        </div>

                        <div className="flex items-center justify-between gap-3 text-xs">
                          <span className="text-slate-600 tabular-nums">
                            Tab: <strong>{log.pindah_tab}</strong> · Toleh:{' '}
                            <strong>{log.toleh_wajah}</strong>
                          </span>
                          {hasLink && (
                            <a
                              href={log.link_bukti}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 font-semibold text-emerald-700"
                            >
                              Bukti Drive
                              <ExternalLink className="h-3.5 w-3.5" />
                            </a>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </>
            )}
          </section>
        )}
      </main>

      {/* Detail Modal: Pegawai */}
      {selectedPegawaiDetail && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-900/55 backdrop-blur-xs p-0 sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="pegawai-detail-title"
        >
          <div className="w-full max-w-xl rounded-t-2xl sm:rounded-2xl border border-slate-200 bg-white shadow-2xl overflow-hidden max-h-[90dvh] flex flex-col">
            <div className="sm:hidden flex justify-center pt-2.5 pb-1 bg-slate-50/70">
              <span className="h-1 w-10 rounded-full bg-slate-300" aria-hidden="true" />
            </div>

            <div className="px-5 sm:px-6 py-4 border-b border-slate-200 bg-slate-50/70 flex items-center justify-between gap-3 shrink-0">
              <div className="min-w-0">
                <h2
                  id="pegawai-detail-title"
                  className="text-base font-bold text-slate-900 truncate"
                >
                  {selectedPegawaiDetail.nama}
                </h2>
                <p className="text-xs text-slate-500 tabular-nums">
                  {selectedPegawaiDetail.unit} · {selectedPegawaiDetail.completedCount} dari{' '}
                  {selectedPegawaiDetail.totalCount} Tes Selesai
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedPegawaiDetail(null)}
                className="h-10 w-10 flex items-center justify-center rounded-xl text-slate-400 hover:bg-slate-200/60 hover:text-slate-800 shrink-0"
                aria-label="Tutup detail pegawai"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="overflow-y-auto divide-y divide-slate-100 pb-safe">
              {pegawaiTests.map((t) => {
                const code = t.id.toUpperCase();
                const isDone = selectedPegawaiDetail.completedIds.has(code);
                const portalLog = selectedPegawaiDetail.portalLogByTest.get(code);
                const fromCleansing = selectedPegawaiDetail.cleansingIds.has(code);
                const hasLink = portalLog && /^https?:\/\//i.test(portalLog.link_bukti);

                return (
                  <div
                    key={t.id}
                    className="px-5 sm:px-6 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2"
                  >
                    <div className="min-w-0 space-y-0.5">
                      <p className="text-sm font-semibold text-slate-900">
                        <span className="font-mono text-xs text-emerald-800 mr-2">
                          {t.id}
                        </span>
                        {t.nama}
                      </p>
                      <p className="text-xs text-slate-500 tabular-nums">
                        {portalLog
                          ? `Dikerjakan via Portal (${portalLog.waktu}) · Pelanggaran: ${portalLog.total_pelanggaran}`
                          : fromCleansing
                            ? 'Tercatat selesai pada rekap cleansing'
                            : 'Belum dikerjakan'}
                      </p>
                    </div>

                    <div className="flex items-center gap-3 shrink-0">
                      {hasLink && (
                        <a
                          href={portalLog.link_bukti}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700 hover:underline whitespace-nowrap"
                        >
                          Bukti Drive
                          <ExternalLink className="h-3.5 w-3.5" />
                        </a>
                      )}
                      <span
                        className={`text-xs font-semibold whitespace-nowrap ${
                          isDone ? 'text-emerald-700' : 'text-slate-400'
                        }`}
                      >
                        {isDone ? 'Selesai' : 'Belum'}
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* Detail Modal: Calon Pegawai */}
      {selectedCalonDetail && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-900/55 backdrop-blur-xs p-0 sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="calon-detail-title"
        >
          <div className="w-full max-w-xl rounded-t-2xl sm:rounded-2xl border border-slate-200 bg-white shadow-2xl overflow-hidden max-h-[90dvh] flex flex-col">
            <div className="sm:hidden flex justify-center pt-2.5 pb-1 bg-slate-50/70">
              <span className="h-1 w-10 rounded-full bg-slate-300" aria-hidden="true" />
            </div>

            <div className="px-5 sm:px-6 py-4 border-b border-slate-200 bg-slate-50/70 flex items-center justify-between gap-3 shrink-0">
              <div className="min-w-0">
                <h2
                  id="calon-detail-title"
                  className="text-base font-bold text-slate-900 truncate"
                >
                  {selectedCalonDetail.nama}
                </h2>
                <p className="text-xs text-slate-500 flex flex-wrap items-center gap-x-2">
                  <span>{selectedCalonDetail.posisi}</span>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono font-semibold text-emerald-800 inline-flex items-center gap-1">
                    <KeyRound className="h-3 w-3" />
                    {selectedCalonDetail.token}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span className="tabular-nums">
                    {selectedCalonDetail.completedCount}/{selectedCalonDetail.totalCount} Selesai
                  </span>
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedCalonDetail(null)}
                className="h-10 w-10 flex items-center justify-center rounded-xl text-slate-400 hover:bg-slate-200/60 hover:text-slate-800 shrink-0"
                aria-label="Tutup detail calon pegawai"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="overflow-y-auto divide-y divide-slate-100 pb-safe">
              {selectedCalonDetail.assignedTests.map((t) => {
                const code = t.id.toUpperCase();
                const log = selectedCalonDetail.logByTest.get(code);
                const isDone = Boolean(log);
                const hasLink = log && /^https?:\/\//i.test(log.link_bukti);

                return (
                  <div
                    key={t.id}
                    className="px-5 sm:px-6 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2"
                  >
                    <div className="min-w-0 space-y-0.5">
                      <p className="text-sm font-semibold text-slate-900">
                        <span className="font-mono text-xs text-emerald-800 mr-2">
                          {t.id}
                        </span>
                        {t.nama}
                      </p>
                      <p className="text-xs text-slate-500 tabular-nums">
                        {log
                          ? `Selesai ${log.waktu} · Tab: ${log.pindah_tab} · Toleh: ${log.toleh_wajah}`
                          : 'Belum dikerjakan'}
                      </p>
                    </div>

                    <div className="flex items-center gap-3 shrink-0">
                      {hasLink && (
                        <a
                          href={log.link_bukti}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700 hover:underline whitespace-nowrap"
                        >
                          Bukti Drive
                          <ExternalLink className="h-3.5 w-3.5" />
                        </a>
                      )}
                      <span
                        className={`text-xs font-semibold whitespace-nowrap ${
                          isDone ? 'text-emerald-700' : 'text-slate-400'
                        }`}
                      >
                        {isDone ? 'Selesai' : 'Belum'}
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* Modal Generator Token Calon Pegawai */}
      <AdminPanelModal
        isOpen={isTokenModalOpen}
        onClose={() => {
          setIsTokenModalOpen(false);
          loadLaporan();
        }}
        masterTests={masterTests}
        pegawaiList={pegawaiList}
        defaultAdminName={session.nama}
      />

      {/* Modal Generator PIN Buka Kunci Unik */}
      <UnlockPinModal
        isOpen={isUnlockPinModalOpen}
        onClose={() => setIsUnlockPinModalOpen(false)}
      />
    </div>
  );
};
