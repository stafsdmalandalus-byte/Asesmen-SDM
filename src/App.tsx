/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useCallback, useEffect, useState } from 'react';
import { AdminDashboardView } from './components/AdminDashboardView';
import { ExamRoomView } from './components/ExamRoomView';
import { LobbyView } from './components/LobbyView';
import { LoginView } from './components/LoginView';
import {
  getCompletedPegawaiTestIdsFromCleansing,
  loadCleansingLookup,
  type CleansingLookup,
} from './services/cleansingData';
import { cekStatusPegawai, fetchInitialData, simpanLogWithRetry } from './services/gasApi';
import {
  flushPendingLogs,
  getPendingLogCount,
} from './services/pendingLogQueue';
import type { MasterTest, PegawaiItem, UserSession } from './types';

export default function App() {
  const [pegawaiList, setPegawaiList] = useState<PegawaiItem[]>([]);
  const [masterTests, setMasterTests] = useState<MasterTest[]>([]);
  const [cleansingLookup, setCleansingLookup] = useState<CleansingLookup | null>(
    null
  );
  const [isLoadingData, setIsLoadingData] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [pendingLogCount, setPendingLogCount] = useState<number>(() =>
    getPendingLogCount()
  );

  const [session, setSession] = useState<UserSession | null>(null);
  const [adminPin, setAdminPin] = useState('');
  const [isAdminDashboardOpen, setIsAdminDashboardOpen] = useState(false);
  const [activeExam, setActiveExam] = useState<{
    test: MasterTest;
    stream: MediaStream;
  } | null>(null);

  const syncPendingLogs = useCallback(async () => {
    if (getPendingLogCount() === 0) {
      setPendingLogCount(0);
      return;
    }
    const result = await flushPendingLogs((payload) =>
      simpanLogWithRetry(payload, { maxAttempts: 3 })
    );
    setPendingLogCount(result.remaining);
  }, []);

  const loadInitialData = useCallback(async () => {
    setIsLoadingData(true);
    setLoadError(null);
    try {
      const [data, lookup] = await Promise.all([
        fetchInitialData(),
        loadCleansingLookup(),
      ]);
      setPegawaiList(data.pegawai);
      setMasterTests(data.master_tes);
      setCleansingLookup(lookup);
    } catch (err) {
      setLoadError(
        err instanceof Error
          ? err.message
          : 'Gagal memuat data awal dari server.'
      );
    } finally {
      setIsLoadingData(false);
    }
  }, []);

  useEffect(() => {
    loadInitialData();
    syncPendingLogs();
  }, [loadInitialData, syncPendingLogs]);

  // Otomatis kirim ulang log cadangan lokal begitu koneksi internet kembali online
  useEffect(() => {
    const handleOnline = () => {
      syncPendingLogs();
    };
    window.addEventListener('online', handleOnline);
    return () => window.removeEventListener('online', handleOnline);
  }, [syncPendingLogs]);

  const enrichPegawaiSession = useCallback(
    (
      rawSession: UserSession,
      lookup: CleansingLookup | null,
      tests: MasterTest[]
    ): UserSession => {
      if (rawSession.tipe !== 'Pegawai') return rawSession;
      const fromCleansing = getCompletedPegawaiTestIdsFromCleansing(
        lookup,
        rawSession.nama,
        tests
      );
      const mergedDone = Array.from(
        new Set([
          ...rawSession.tes_selesai.map((id) => id.toUpperCase()),
          ...fromCleansing,
        ])
      );
      return {
        ...rawSession,
        tes_selesai: mergedDone,
      };
    },
    []
  );

  const handleLoginSuccess = (
    loggedInSession: UserSession,
    verifiedSecret?: string
  ) => {
    setSession(
      enrichPegawaiSession(loggedInSession, cleansingLookup, masterTests)
    );
    setAdminPin(verifiedSecret ?? '');
    setIsAdminDashboardOpen(false);
    syncPendingLogs();
  };

  const handleStartExam = (test: MasterTest, stream: MediaStream) => {
    setIsAdminDashboardOpen(false);
    setActiveExam({ test, stream });
  };

  const handleExamFinishSuccess = (
    completedTestId: string,
    queuedLocally?: boolean
  ) => {
    const normalizedId = completedTestId.toUpperCase();
    setSession((prev) => {
      if (!prev) return prev;
      const alreadyDone = prev.tes_selesai.some(
        (id) => id.toUpperCase() === normalizedId
      );
      if (alreadyDone) return prev;
      return {
        ...prev,
        tes_selesai: [...prev.tes_selesai, normalizedId],
      };
    });
    setActiveExam(null);
    setPendingLogCount(getPendingLogCount());
    if (queuedLocally) {
      window.setTimeout(() => {
        syncPendingLogs();
      }, 3000);
    }
  };

  const handleLogout = () => {
    if (activeExam) {
      activeExam.stream.getTracks().forEach((track) => track.stop());
      setActiveExam(null);
    }
    setIsAdminDashboardOpen(false);
    setAdminPin('');
    setSession(null);
  };

  const handleRefreshPegawaiStatus = useCallback(async () => {
    await syncPendingLogs();
    if (!session || session.tipe !== 'Pegawai') return;
    try {
      const updatedDone = await cekStatusPegawai(session.nama);
      setSession((prev) => {
        if (!prev) return prev;
        const fromCleansing = getCompletedPegawaiTestIdsFromCleansing(
          cleansingLookup,
          prev.nama,
          masterTests
        );
        const merged = Array.from(
          new Set([
            ...prev.tes_selesai.map((id) => id.toUpperCase()),
            ...updatedDone.map((id) => id.toUpperCase()),
            ...fromCleansing,
          ])
        );
        return { ...prev, tes_selesai: merged };
      });
    } catch {
      // Tetap pertahankan state saat ini jika gagal terhubung ke GAS
    }
  }, [session, cleansingLookup, masterTests, syncPendingLogs]);

  if (session && activeExam) {
    return (
      <ExamRoomView
        session={session}
        test={activeExam.test}
        cameraStream={activeExam.stream}
        onFinishSuccess={handleExamFinishSuccess}
      />
    );
  }

  if (session && isAdminDashboardOpen) {
    return (
      <AdminDashboardView
        session={session}
        adminPin={adminPin}
        pegawaiList={pegawaiList}
        masterTests={masterTests}
        cleansingLookup={cleansingLookup}
        onBackToLobby={() => setIsAdminDashboardOpen(false)}
      />
    );
  }

  if (session) {
    return (
      <LobbyView
        session={session}
        masterTests={masterTests}
        pegawaiList={pegawaiList}
        pendingLogCount={pendingLogCount}
        onSyncPendingLogs={syncPendingLogs}
        onOpenAdminDashboard={() => setIsAdminDashboardOpen(true)}
        onStartExam={handleStartExam}
        onRefreshStatus={handleRefreshPegawaiStatus}
        onLogout={handleLogout}
      />
    );
  }

  return (
    <LoginView
      pegawaiList={pegawaiList}
      masterTests={masterTests}
      isLoadingData={isLoadingData}
      loadError={loadError}
      onRetryLoad={loadInitialData}
      onLoginSuccess={handleLoginSuccess}
    />
  );
}
