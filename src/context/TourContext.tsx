import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { TOUR_CHAPTERS, type TourChapter } from '../lib/tourChapters';
import { setTourWriteInterceptor } from '../lib/firestoreService';
import type { TourSandboxData } from '../lib/tourData';
import type { RouteKey } from '../components/Layout';

const TOUR_SEEN_PREFIX = 'road_erp_tour_seen_v1_';

interface TourContextValue {
  tourActive: boolean;
  tourLoading: boolean;
  tourData: TourSandboxData | null;
  chapterIndex: number;
  currentChapter: TourChapter;
  tourToast: string | null;
  dismissTourToast: () => void;
  showWelcomePrompt: boolean;
  dismissWelcomePrompt: () => void;
  startTour: (startChapterIndex?: number) => Promise<void>;
  exitTour: () => void;
  goToChapter: (index: number) => void;
  nextChapter: () => void;
  prevChapter: () => void;
}

const TourContext = createContext<TourContextValue | null>(null);

export function TourProvider({
  uid,
  onNavigate,
  children,
}: {
  uid: string | null;
  onNavigate?: (route: RouteKey) => void;
  children: React.ReactNode;
}) {
  const [tourActive, setTourActive] = useState(false);
  const [tourLoading, setTourLoading] = useState(false);
  const [tourData, setTourData] = useState<TourSandboxData | null>(null);
  const [chapterIndex, setChapterIndex] = useState(0);
  const [tourToast, setTourToast] = useState<string | null>(null);
  const [welcomeDismissed, setWelcomeDismissed] = useState(true);

  useEffect(() => {
    if (!uid) {
      setWelcomeDismissed(true);
      return;
    }
    try {
      const seen = localStorage.getItem(`${TOUR_SEEN_PREFIX}${uid}`);
      setWelcomeDismissed(seen === '1');
    } catch {
      setWelcomeDismissed(true);
    }
  }, [uid]);

  const markSeen = useCallback(() => {
    setWelcomeDismissed(true);
    if (!uid) return;
    try {
      localStorage.setItem(`${TOUR_SEEN_PREFIX}${uid}`, '1');
    } catch {
      // ignore storage errors
    }
  }, [uid]);

  const showSimulatedToast = useCallback((label: string) => {
    setTourToast(`Tour Mode: "${label}" simulated — your real company data is untouched.`);
  }, []);

  useEffect(() => {
    if (!tourToast) return;
    const t = setTimeout(() => setTourToast(null), 4000);
    return () => clearTimeout(t);
  }, [tourToast]);

  // Arm / disarm hard Firestore write interceptor whenever Tour Mode toggles
  useEffect(() => {
    if (tourActive) {
      setTourWriteInterceptor(showSimulatedToast);
    } else {
      setTourWriteInterceptor(null);
    }
    return () => setTourWriteInterceptor(null);
  }, [tourActive, showSimulatedToast]);

  const startTour = useCallback(
    async (startIdx = 0) => {
      markSeen();
      setTourLoading(true);
      try {
        // Lazy-load fixture data ONLY when user starts the tour (0 KB initial load!)
        const mod = await import('../lib/tourData');
        const data = mod.buildTourSandboxData();
        const clamped = Math.max(0, Math.min(TOUR_CHAPTERS.length - 1, startIdx));
        setTourData(data);
        setChapterIndex(clamped);
        setTourActive(true);
        onNavigate?.(TOUR_CHAPTERS[clamped].route);
      } finally {
        setTourLoading(false);
      }
    },
    [markSeen, onNavigate]
  );

  const exitTour = useCallback(() => {
    setTourWriteInterceptor(null);
    setTourActive(false);
    setTourData(null);
    setTourToast(null);
    onNavigate?.('home');
  }, [onNavigate]);

  const goToChapter = useCallback(
    (idx: number) => {
      const clamped = Math.max(0, Math.min(TOUR_CHAPTERS.length - 1, idx));
      setChapterIndex(clamped);
      onNavigate?.(TOUR_CHAPTERS[clamped].route);
    },
    [onNavigate]
  );

  const nextChapter = useCallback(() => {
    if (chapterIndex >= TOUR_CHAPTERS.length - 1) {
      exitTour();
      return;
    }
    goToChapter(chapterIndex + 1);
  }, [chapterIndex, goToChapter, exitTour]);

  const prevChapter = useCallback(() => {
    goToChapter(chapterIndex - 1);
  }, [chapterIndex, goToChapter]);

  const dismissTourToast = useCallback(() => setTourToast(null), []);
  const currentChapter = TOUR_CHAPTERS[chapterIndex] || TOUR_CHAPTERS[0];

  const value = useMemo<TourContextValue>(
    () => ({
      tourActive,
      tourLoading,
      tourData,
      chapterIndex,
      currentChapter,
      tourToast,
      dismissTourToast,
      showWelcomePrompt: Boolean(uid) && !tourActive && !welcomeDismissed,
      dismissWelcomePrompt: markSeen,
      startTour,
      exitTour,
      goToChapter,
      nextChapter,
      prevChapter,
    }),
    [
      tourActive,
      tourLoading,
      tourData,
      chapterIndex,
      currentChapter,
      tourToast,
      dismissTourToast,
      uid,
      welcomeDismissed,
      markSeen,
      startTour,
      exitTour,
      goToChapter,
      nextChapter,
      prevChapter,
    ]
  );

  return <TourContext.Provider value={value}>{children}</TourContext.Provider>;
}

export function useTour(): TourContextValue {
  const ctx = useContext(TourContext);
  if (!ctx) throw new Error('useTour must be used inside TourProvider');
  return ctx;
}
