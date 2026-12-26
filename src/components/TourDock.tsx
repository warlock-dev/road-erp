import { useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Compass,
  List,
  Minimize2,
  Maximize2,
  Sparkles,
  X,
  CheckCircle2,
  ShieldCheck,
} from 'lucide-react';
import { useTour } from '../context/TourContext';
import { TOUR_CHAPTERS } from '../lib/tourChapters';

export function TourDock() {
  const {
    tourActive,
    tourLoading,
    chapterIndex,
    currentChapter,
    tourToast,
    dismissTourToast,
    showWelcomePrompt,
    dismissWelcomePrompt,
    startTour,
    exitTour,
    goToChapter,
    nextChapter,
    prevChapter,
  } = useTour();

  const [menuOpen, setMenuOpen] = useState(false);
  const [minimized, setMinimized] = useState(false);

  return (
    <>
      {/* First-time non-blocking welcome card */}
      {showWelcomePrompt && (
        <div className="no-print fixed bottom-20 left-3 right-3 z-40 mx-auto max-w-md overflow-hidden rounded-2xl border border-orange-200 bg-white shadow-2xl lg:bottom-6 lg:left-auto lg:right-6">
          <div className="h-1 bg-gradient-to-r from-orange-500 to-amber-500" />
          <div className="flex items-start gap-3 p-4">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-orange-100 text-orange-600">
              <Compass className="h-5 w-5" />
            </div>
            <div className="min-w-0 flex-1">
              <h3 className="text-sm font-bold text-slate-900">
                New here? Take a 3-minute guided tour
              </h3>
              <p className="mt-1 text-xs leading-relaxed text-slate-600">
                Explore all 8 chapters with realistic sample data. Nothing touches your real company records, and closing clears everything instantly.
              </p>
              <div className="mt-3 flex flex-wrap gap-2">
                <button
                  type="button"
                  disabled={tourLoading}
                  onClick={() => startTour(0)}
                  className="btn-primary !px-3.5 !py-1.5 !text-xs"
                >
                  <Sparkles className="h-3.5 w-3.5" />
                  {tourLoading ? 'Loading...' : 'Start Tour'}
                </button>
                <button
                  type="button"
                  onClick={dismissWelcomePrompt}
                  className="btn-secondary !px-3 !py-1.5 !text-xs"
                >
                  Skip for now
                </button>
              </div>
            </div>
            <button
              type="button"
              onClick={dismissWelcomePrompt}
              className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              aria-label="Dismiss tour prompt"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>
      )}

      {/* Top safety banner while touring */}
      {tourActive && (
        <div className="no-print fixed left-0 right-0 top-0 z-50 flex flex-wrap items-center justify-between gap-2 bg-gradient-to-r from-slate-950 via-slate-900 to-orange-950 px-3 py-1.5 text-[11px] font-semibold text-white shadow-md sm:px-5">
          <div className="flex items-center gap-2">
            <ShieldCheck className="h-3.5 w-3.5 shrink-0 text-amber-400" />
            <span>
              <b className="text-amber-300">TOUR MODE</b> · Sample data only (nothing saved to your company)
            </span>
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => {
                setMinimized(false);
                setMenuOpen((v) => !v);
              }}
              className="inline-flex items-center gap-1 rounded-lg border border-white/20 bg-white/10 px-2.5 py-1 text-[10px] font-bold text-white transition hover:bg-white/20"
            >
              <List className="h-3 w-3" />
              Chapters ({chapterIndex + 1}/{TOUR_CHAPTERS.length})
            </button>
            <button
              type="button"
              onClick={exitTour}
              className="inline-flex items-center gap-1 rounded-lg bg-orange-600 px-2.5 py-1 text-[10px] font-bold text-white transition hover:bg-orange-500"
            >
              <X className="h-3 w-3" />
              Exit Tour
            </button>
          </div>
        </div>
      )}

      {/* Simulated-write toast */}
      {tourActive && tourToast && (
        <div className="no-print fixed left-1/2 top-12 z-50 flex max-w-[92vw] -translate-x-1/2 items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2 text-xs font-semibold text-emerald-900 shadow-lg">
          <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
          <span>{tourToast}</span>
          <button
            type="button"
            onClick={dismissTourToast}
            className="ml-1 rounded p-0.5 text-emerald-700 hover:bg-emerald-100"
            aria-label="Close notice"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* Floating Tour Guide Dock */}
      {tourActive && (
        <div className="no-print fixed bottom-20 left-3 right-3 z-40 mx-auto max-w-md lg:bottom-5 lg:left-auto lg:right-5 lg:w-[370px]">
          {/* Chapter Jump Popover */}
          {menuOpen && (
            <div className="mb-2 max-h-[55vh] overflow-y-auto rounded-2xl border border-slate-200 bg-white p-2 shadow-2xl">
              <div className="mb-1.5 flex items-center justify-between px-2 pt-1">
                <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                  Jump to Chapter
                </span>
                <button
                  type="button"
                  onClick={() => setMenuOpen(false)}
                  className="rounded p-1 text-slate-400 hover:bg-slate-100"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
              <div className="space-y-0.5">
                {TOUR_CHAPTERS.map((ch, idx) => {
                  const active = idx === chapterIndex;
                  return (
                    <button
                      key={ch.id}
                      type="button"
                      onClick={() => {
                        goToChapter(idx);
                        setMenuOpen(false);
                      }}
                      className={`flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-left transition ${
                        active
                          ? 'bg-orange-50 text-orange-900 ring-1 ring-orange-200'
                          : 'text-slate-700 hover:bg-slate-50'
                      }`}
                    >
                      <span
                        className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-lg text-[11px] font-bold ${
                          active ? 'bg-orange-600 text-white' : 'bg-slate-100 text-slate-600'
                        }`}
                      >
                        {ch.num}
                      </span>
                      <div className="min-w-0 flex-1">
                        <div className="truncate text-xs font-bold">{ch.title}</div>
                        <div className="text-[10px] text-slate-500">{ch.audience}</div>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {minimized ? (
            <button
              type="button"
              onClick={() => setMinimized(false)}
              className="ml-auto flex items-center gap-2 rounded-full bg-slate-900 px-4 py-2 text-xs font-bold text-white shadow-xl ring-2 ring-orange-500/60 transition hover:bg-slate-800"
            >
              <Compass className="h-4 w-4 text-orange-400" />
              <span>
                Ch {currentChapter.num}/{TOUR_CHAPTERS.length}: {currentChapter.title}
              </span>
              <Maximize2 className="h-3.5 w-3.5 text-slate-400" />
            </button>
          ) : (
            <div className="overflow-hidden rounded-2xl border border-slate-700/80 bg-slate-900 text-white shadow-2xl">
              {/* Progress bar */}
              <div className="h-1 w-full bg-slate-800">
                <div
                  className="h-full bg-gradient-to-r from-orange-500 to-amber-400 transition-all duration-300"
                  style={{ width: `${((chapterIndex + 1) / TOUR_CHAPTERS.length) * 100}%` }}
                />
              </div>

              <div className="p-4">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="flex items-center gap-1.5">
                      <span className="rounded-md bg-orange-600 px-1.5 py-0.5 text-[10px] font-bold">
                        CHAPTER {currentChapter.num} / {TOUR_CHAPTERS.length}
                      </span>
                      <span className="rounded-md bg-white/10 px-1.5 py-0.5 text-[10px] font-semibold text-slate-300">
                        {currentChapter.audience}
                      </span>
                    </div>
                    <h3 className="mt-1.5 text-sm font-bold leading-snug text-white">
                      {currentChapter.title}
                    </h3>
                  </div>
                  <div className="flex shrink-0 items-center gap-1">
                    <button
                      type="button"
                      onClick={() => setMenuOpen((v) => !v)}
                      className="rounded-lg p-1.5 text-slate-300 hover:bg-white/10 hover:text-white"
                      title="Jump to chapter"
                    >
                      <List className="h-4 w-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setMinimized(true)}
                      className="rounded-lg p-1.5 text-slate-300 hover:bg-white/10 hover:text-white"
                      title="Minimize guide"
                    >
                      <Minimize2 className="h-4 w-4" />
                    </button>
                  </div>
                </div>

                <p className="mt-2 text-xs leading-relaxed text-slate-300">
                  {currentChapter.summary}
                </p>

                <ul className="mt-2.5 space-y-1 rounded-xl bg-white/[0.06] p-2.5 text-[11px] leading-snug text-slate-200">
                  {currentChapter.highlights.map((h, i) => (
                    <li key={i} className="flex items-start gap-1.5">
                      <span className="mt-0.5 text-orange-400">•</span>
                      <span>{h}</span>
                    </li>
                  ))}
                </ul>

                <div className="mt-3 flex items-center justify-between gap-2">
                  <button
                    type="button"
                    disabled={chapterIndex === 0}
                    onClick={prevChapter}
                    className="inline-flex items-center gap-1 rounded-xl border border-white/15 bg-white/5 px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-white/10 disabled:opacity-35"
                  >
                    <ChevronLeft className="h-3.5 w-3.5" />
                    Prev
                  </button>
                  <button
                    type="button"
                    onClick={exitTour}
                    className="text-[11px] font-semibold text-slate-400 transition hover:text-white"
                  >
                    Exit
                  </button>
                  <button
                    type="button"
                    onClick={nextChapter}
                    className="inline-flex items-center gap-1 rounded-xl bg-orange-600 px-3.5 py-1.5 text-xs font-bold text-white shadow-sm transition hover:bg-orange-500"
                  >
                    {chapterIndex >= TOUR_CHAPTERS.length - 1 ? 'Finish Tour' : 'Next'}
                    <ChevronRight className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      )}
    </>
  );
}
