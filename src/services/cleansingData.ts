import type { MasterTest } from '../types';

const CLEANSING_CSV_PATH =
  '/assets/aistudio/Tes_kemampuan_pegawai_Al_Andalus_2026_4377dbda';

export interface CleansingStatusFlags {
  analogiVerbal: boolean;
  ketelitian: boolean;
  hitungCepat: boolean;
  aqidahAkhlaq: boolean;
  tesKepribadian: boolean;
  cekKepribadian: boolean;
}

export interface CleansingLookup {
  byFullName: Map<string, CleansingStatusFlags>;
  byBaseName: Map<string, CleansingStatusFlags>;
}

function parseCsvLine(line: string): string[] {
  const result: string[] = [];
  let current = '';
  let inQuotes = false;

  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === ',' && !inQuotes) {
      result.push(current);
      current = '';
    } else {
      current += ch;
    }
  }
  result.push(current);
  return result;
}

function normalizeFullName(name: string): string {
  return String(name || '')
    .toLowerCase()
    .replace(/^dr\.?\s+/i, '')
    .replace(/\.+$/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function normalizeBaseName(name: string): string {
  const beforeComma = String(name || '').split(',')[0] ?? '';
  return normalizeFullName(beforeComma);
}

function mergeFlags(
  existing: CleansingStatusFlags | undefined,
  incoming: CleansingStatusFlags
): CleansingStatusFlags {
  if (!existing) return { ...incoming };
  return {
    analogiVerbal: existing.analogiVerbal || incoming.analogiVerbal,
    ketelitian: existing.ketelitian || incoming.ketelitian,
    hitungCepat: existing.hitungCepat || incoming.hitungCepat,
    aqidahAkhlaq: existing.aqidahAkhlaq || incoming.aqidahAkhlaq,
    tesKepribadian: existing.tesKepribadian || incoming.tesKepribadian,
    cekKepribadian: existing.cekKepribadian || incoming.cekKepribadian,
  };
}

let cachedLookupPromise: Promise<CleansingLookup> | null = null;

export function loadCleansingLookup(): Promise<CleansingLookup> {
  if (!cachedLookupPromise) {
    cachedLookupPromise = (async () => {
      const byFullName = new Map<string, CleansingStatusFlags>();
      const byBaseName = new Map<string, CleansingStatusFlags>();

      try {
        const response = await fetch(CLEANSING_CSV_PATH);
        if (!response.ok) {
          return { byFullName, byBaseName };
        }

        const text = await response.text();
        const lines = text.split(/\r?\n/).filter((l) => l.trim().length > 0);
        if (lines.length < 2) {
          return { byFullName, byBaseName };
        }

        // Kolom CSV cleansing:
        // 0: Daftar Pegawai
        // 1: Tes Analogi Verbal
        // 2: Tes ketelitian
        // 3: Tes Hitung cepat
        // 4: Tes Aqidah Akhlaq
        // 5: Tes kepribadian
        // 6: Cek kepribadian
        for (let i = 1; i < lines.length; i++) {
          const cols = parseCsvLine(lines[i]);
          const rawName = (cols[0] ?? '').trim();
          if (!rawName) continue;

          const isSudah = (idx: number) =>
            String(cols[idx] ?? '').trim().toLowerCase() === 'sudah';

          const flags: CleansingStatusFlags = {
            analogiVerbal: isSudah(1),
            ketelitian: isSudah(2),
            hitungCepat: isSudah(3),
            aqidahAkhlaq: isSudah(4),
            tesKepribadian: isSudah(5),
            cekKepribadian: isSudah(6),
          };

          const fullKey = normalizeFullName(rawName);
          if (fullKey) {
            byFullName.set(fullKey, mergeFlags(byFullName.get(fullKey), flags));
          }

          const baseKey = normalizeBaseName(rawName);
          if (baseKey) {
            byBaseName.set(baseKey, mergeFlags(byBaseName.get(baseKey), flags));
          }
        }
      } catch {
        // Fallback aman jika file tidak dapat dimuat
      }

      return { byFullName, byBaseName };
    })();
  }

  return cachedLookupPromise;
}

export function getCompletedPegawaiTestIdsFromCleansing(
  lookup: CleansingLookup | null,
  namaPegawai: string,
  masterTests: MasterTest[]
): string[] {
  if (!lookup || !namaPegawai.trim() || masterTests.length === 0) return [];

  const fullKey = normalizeFullName(namaPegawai);
  const baseKey = normalizeBaseName(namaPegawai);

  const flags =
    lookup.byFullName.get(fullKey) ?? lookup.byBaseName.get(baseKey);
  if (!flags) return [];

  const completedIds: string[] = [];

  for (const test of masterTests) {
    const target = test.target.trim().toLowerCase();
    const isForPegawai =
      target === '' ||
      target === 'semua' ||
      target === 'pegawai' ||
      (target.includes('pegawai') && !target.includes('calon'));

    if (!isForPegawai) continue;

    const nameLower = test.nama.toLowerCase();
    const id = test.id.trim().toUpperCase();

    if (
      flags.analogiVerbal &&
      (nameLower.includes('analogi') || nameLower.includes('verbal'))
    ) {
      completedIds.push(id);
    }
    if (
      flags.ketelitian &&
      (nameLower.includes('ketelitian') || nameLower.includes('teliti'))
    ) {
      completedIds.push(id);
    }
    if (flags.hitungCepat && nameLower.includes('hitung')) {
      completedIds.push(id);
    }
    if (
      flags.aqidahAkhlaq &&
      (nameLower.includes('aqidah') ||
        nameLower.includes('akhlaq') ||
        nameLower.includes('akhlak'))
    ) {
      completedIds.push(id);
    }
    if (flags.tesKepribadian && nameLower.includes('tes kepribadian')) {
      completedIds.push(id);
    }
    if (flags.cekKepribadian && nameLower.includes('cek kepribadian')) {
      completedIds.push(id);
    }
  }

  return Array.from(new Set(completedIds));
}
