/**
 * ProgressChart — Simple, readable session-by-session progress chart.
 *
 * Shows one row per session with:
 *  • Pose name + date
 *  • Pose Accuracy bar  (green)
 *  • Hold Rate bar      (blue)
 *  • Duration badge
 * Clicking a row opens the session detail modal.
 */

import type { SessionSummaryData } from '../types/session'
import { POSE_META, type PoseClassId } from '../lib/landmarks'

export interface ProgressChartProps {
  sessions: SessionSummaryData[]
  height?: number          // kept for API compatibility, not used
  onInspectSession?: (session: SessionSummaryData) => void
}

function formatDuration(sec: number): string {
  const s = Math.max(0, Math.round(Number(sec) || 0))
  const m = Math.floor(s / 60)
  const r = s % 60
  return m > 0 ? `${m}m ${r}s` : `${r}s`
}

function AccuracyColour(pct: number) {
  if (pct >= 75) return { bar: 'bg-emerald-500', text: 'text-emerald-400', border: 'border-emerald-500/40' }
  if (pct >= 50) return { bar: 'bg-amber-400',   text: 'text-amber-400',   border: 'border-amber-400/40'   }
  return               { bar: 'bg-rose-500',    text: 'text-rose-400',    border: 'border-rose-500/40'    }
}

export function ProgressChart({ sessions, onInspectSession }: ProgressChartProps) {
  // Sort oldest → newest so progress reads left-to-right
  const sorted = [...sessions].sort((a, b) => a.timestamp - b.timestamp)

  if (sorted.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-[#363739] bg-[#07080a]/60 py-12 text-center">
        <span className="text-3xl">📊</span>
        <p className="mt-2 text-sm font-semibold text-white">No sessions yet</p>
        <p className="mt-1 text-xs text-[#9c9c9d]">Save a practice session to see your progress here.</p>
      </div>
    )
  }

  return (
    <div className="space-y-1.5">
      {/* Legend */}
      <div className="flex items-center gap-4 pb-2 text-[11px] font-mono text-[#6a6b6c]">
        <span className="flex items-center gap-1.5">
          <span className="h-2 w-2 rounded-full bg-emerald-500" /> Pose Accuracy
        </span>
        <span className="flex items-center gap-1.5">
          <span className="h-2 w-2 rounded-full bg-sky-500" /> Hold Rate
        </span>
        <span className="ml-auto text-[10px]">Session #{1} → #{sorted.length}</span>
      </div>

      {/* One row per session */}
      {sorted.map((s, idx) => {
        const acc      = Math.max(0, Math.min(100, Number(s.cameraAccuracy) || 0))
        const holdPct  = s.durationSec > 0
          ? Math.round((Number(s.matchedTimeSec) / Number(s.durationSec)) * 100)
          : 0
        const col      = AccuracyColour(acc)
        const poseName = s.poseName || POSE_META[s.poseId as PoseClassId]?.name || s.poseId
        const dateStr  = new Date(s.timestamp).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })

        return (
          <button
            key={s.id}
            type="button"
            onClick={() => onInspectSession?.(s)}
            className="group w-full rounded-xl border border-[#363739]/60 bg-[#111214] px-4 py-3 text-left transition-all hover:border-[#454647] hover:bg-[#1b1c1e]"
          >
            <div className="flex items-center gap-3">
              {/* Session number */}
              <span className="w-7 shrink-0 text-center text-[11px] font-mono text-[#6a6b6c]">
                #{idx + 1}
              </span>

              {/* Pose name + date */}
              <div className="w-36 shrink-0">
                <p className="truncate text-xs font-semibold text-white">{poseName}</p>
                <p className="text-[10px] font-mono text-[#6a6b6c]">{dateStr}</p>
              </div>

              {/* Bars block */}
              <div className="min-w-0 flex-1 space-y-1.5">
                {/* Accuracy bar */}
                <div className="flex items-center gap-2">
                  <span className="w-14 shrink-0 text-[10px] font-mono text-[#6a6b6c]">Accuracy</span>
                  <div className="relative h-4 flex-1 overflow-hidden rounded-md bg-[#07080a]">
                    <div
                      className={`h-full rounded-md transition-all duration-500 ${col.bar}`}
                      style={{ width: `${acc}%` }}
                    />
                    <span className="absolute inset-0 flex items-center justify-end pr-1.5 text-[10px] font-mono font-bold text-white">
                      {acc}%
                    </span>
                  </div>
                </div>

                {/* Hold rate bar */}
                <div className="flex items-center gap-2">
                  <span className="w-14 shrink-0 text-[10px] font-mono text-[#6a6b6c]">Hold</span>
                  <div className="relative h-4 flex-1 overflow-hidden rounded-md bg-[#07080a]">
                    <div
                      className="h-full rounded-md bg-sky-500 transition-all duration-500"
                      style={{ width: `${holdPct}%` }}
                    />
                    <span className="absolute inset-0 flex items-center justify-end pr-1.5 text-[10px] font-mono font-bold text-white">
                      {holdPct}%
                    </span>
                  </div>
                </div>
              </div>

              {/* Duration badge + inspect hint */}
              <div className="shrink-0 text-right">
                <span className="rounded border border-[#363739] bg-[#07080a] px-2 py-0.5 text-[10px] font-mono text-[#9c9c9d]">
                  {formatDuration(s.durationSec)}
                </span>
                <p className="mt-1 text-[9px] font-mono text-[#6a6b6c] opacity-0 transition-opacity group-hover:opacity-100">
                  tap to inspect →
                </p>
              </div>
            </div>
          </button>
        )
      })}
    </div>
  )
}
