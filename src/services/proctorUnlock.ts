const INSTITUTION_SALT = 'YDIW-AL-ANDALUS-SDM-PROCTOR-2026-V1';

/**
 * Menghapus karakter selain angka dari kode kunci atau PIN.
 */
export function normalizeDigits(value: string): string {
  return String(value || '').replace(/\D/g, '');
}

/**
 * Memformat 6 digit kode kunci menjadi "XXX-XXX" agar mudah dibaca/disebutkan ke pengawas.
 */
export function formatChallengeCode(rawDigits: string): string {
  const clean = normalizeDigits(rawDigits).slice(0, 6);
  if (clean.length <= 3) return clean;
  return `${clean.slice(0, 3)}-${clean.slice(3)}`;
}

/**
 * Membuat Kode Kunci acak 6 digit unik setiap kali layar ujian terkunci.
 */
export function generateLockChallengeCode(): string {
  const bytes = new Uint32Array(1);
  let num = 0;

  if (typeof window !== 'undefined' && window.crypto?.getRandomValues) {
    window.crypto.getRandomValues(bytes);
    num = 100000 + (bytes[0] % 900000);
  } else {
    num = 100000 + Math.floor(Math.random() * 900000);
  }

  return formatChallengeCode(String(num));
}

/**
 * Menghasilkan PIN Pembuka 6 digit yang unik untuk satu Kode Kunci tertentu.
 * Bersifat deterministik tanpa butuh server sehingga tetap bisa membuka layar
 * walaupun internet peserta sedang terputus, dan tidak bisa dipakai ulang pada kode kunci lain.
 */
export function deriveUniqueUnlockPin(challengeCode: string): string {
  const digits = normalizeDigits(challengeCode);
  if (digits.length !== 6) return '';

  const seed = `${INSTITUTION_SALT}:${digits}:UNLOCK`;
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;

  for (let i = 0; i < seed.length; i++) {
    const ch = seed.charCodeAt(i);
    h1 ^= ch;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= ch + ((i + 1) * 31);
    h2 = Math.imul(h2, 0x85ebca6b);
  }

  // Final avalanche mix
  h1 ^= h2 >>> 13;
  h1 = Math.imul(h1, 0xc2b2ae35);
  h1 ^= h1 >>> 16;

  const positive = (h1 >>> 0) % 1000000;
  return String(positive).padStart(6, '0');
}

/**
 * Memverifikasi kecocokan PIN yang dimasukkan pengawas dengan Kode Kunci sesi saat ini.
 */
export function verifyUniqueUnlockPin(
  challengeCode: string,
  inputPin: string
): boolean {
  const expected = deriveUniqueUnlockPin(challengeCode);
  const actual = normalizeDigits(inputPin);
  if (expected.length !== 6 || actual.length !== 6) return false;
  return expected === actual;
}
