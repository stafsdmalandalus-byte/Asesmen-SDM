import * as faceapi from 'face-api.js';

export type HeadPoseStatus = 'center' | 'left' | 'right' | 'missing';

export interface HeadPoseReading {
  status: HeadPoseStatus;
  noseRatio: number;
  yawEstimateDeg: number;
}

const LOCAL_MODEL_URL = '/models';
const FALLBACK_CDN_MODEL_URL =
  'https://raw.githubusercontent.com/justadudewhohacks/face-api.js/master/weights';

let modelsReadyPromise: Promise<void> | null = null;

/**
 * Memuat bobot model ringan face-api.js (TinyFaceDetector + FaceLandmark68TinyNet)
 * dari folder lokal /models (dengan fallback CDN otomatis) sekali saja per sesi browser.
 */
export async function initFaceApiModels(): Promise<void> {
  if (modelsReadyPromise) return modelsReadyPromise;

  modelsReadyPromise = (async () => {
    try {
      await Promise.all([
        faceapi.nets.tinyFaceDetector.loadFromUri(LOCAL_MODEL_URL),
        faceapi.nets.faceLandmark68TinyNet.loadFromUri(LOCAL_MODEL_URL),
      ]);
    } catch {
      await Promise.all([
        faceapi.nets.tinyFaceDetector.loadFromUri(FALLBACK_CDN_MODEL_URL),
        faceapi.nets.faceLandmark68TinyNet.loadFromUri(FALLBACK_CDN_MODEL_URL),
      ]);
    }
  })().catch((err) => {
    modelsReadyPromise = null;
    throw err;
  });

  return modelsReadyPromise;
}

const TINY_DETECTOR_OPTIONS = new faceapi.TinyFaceDetectorOptions({
  inputSize: 224,
  scoreThreshold: 0.45,
});

/**
 * Mendeteksi arah gerakan kepala (toleh kanan / toleh kiri / wajah hilang)
 * menggunakan 68-point facial landmarks dari face-api.js.
 */
export async function detectHeadPoseWithFaceApi(
  videoEl: HTMLVideoElement
): Promise<HeadPoseReading> {
  if (
    videoEl.readyState < 2 ||
    videoEl.videoWidth === 0 ||
    videoEl.videoHeight === 0
  ) {
    return { status: 'center', noseRatio: 0.5, yawEstimateDeg: 0 };
  }

  const detection = await faceapi
    .detectSingleFace(videoEl, TINY_DETECTOR_OPTIONS)
    .withFaceLandmarks(true);

  if (!detection || !detection.landmarks) {
    return { status: 'missing', noseRatio: 0.5, yawEstimateDeg: 0 };
  }

  const jaw = detection.landmarks.getJawOutline();
  const nose = detection.landmarks.getNose();

  if (jaw.length < 17 || nose.length < 4) {
    return { status: 'center', noseRatio: 0.5, yawEstimateDeg: 0 };
  }

  // Pada kamera depan standar (frame asli sebelum mirror CSS):
  // jaw[0] = sisi kiri gambar (pipi kanan peserta)
  // jaw[16] = sisi kanan gambar (pipi kiri peserta)
  // nose[3] = ujung hidung
  const jawLeftX = jaw[0].x;
  const jawRightX = jaw[16].x;
  const noseTipX = nose[3].x;

  const faceWidth = Math.max(1, jawRightX - jawLeftX);
  const noseRatio = (noseTipX - jawLeftX) / faceWidth;

  // Estimasi kasar sudut yaw dalam derajat (-60 s.d. +60)
  const yawEstimateDeg = Math.round((noseRatio - 0.5) * 140);

  // Ambang batas terukur agar tidak mudah false-positive saat membaca soal layar lebar
  if (noseRatio < 0.31) {
    return {
      status: 'right',
      noseRatio,
      yawEstimateDeg,
    };
  }

  if (noseRatio > 0.69) {
    return {
      status: 'left',
      noseRatio,
      yawEstimateDeg,
    };
  }

  return {
    status: 'center',
    noseRatio,
    yawEstimateDeg,
  };
}
