import { useEffect, useState } from 'react'
import {
  subscribePressure,
  DEFAULT_SNAPSHOT,
  type PressureSnapshot,
} from '../services/pressureService'

function toPercent(raw: number): number {
  return Math.round((raw / 1023) * 100)
}

function textColour(pct: number): string {
  if (pct >= 75) return 'text-rose-400'
  if (pct >= 45) return 'text-amber-400'
  return 'text-emerald-400'
}

interface CompactPressureCardProps {
  onClose?: () => void
}

export function CompactPressureCard({ onClose }: CompactPressureCardProps) {
  const [data, setData] = useState<PressureSnapshot>(DEFAULT_SNAPSHOT)
  const [connected, setConnected] = useState<'connecting' | 'live' | 'error'>('connecting')

  useEffect(() => {
    const unsub = subscribePressure(
      (snap) => {
        setData(snap)
        setConnected('live')
      },
      () => {
        setConnected('error')
      },
    )
    return unsub
  }, [])

  const frontL = toPercent(data.front.fsr1)
  const frontR = toPercent(data.front.fsr2)
  const midL   = toPercent(data.middle.fsr1)
  const midR   = toPercent(data.middle.fsr2)
  const backL  = toPercent(data.back.fsr1)
  const backR  = toPercent(data.back.fsr2)

  const overallLoad = Math.round((frontL + frontR + midL + midR + backL + backR) / 6)
  const leftLoad    = Math.round((frontL + midL + backL) / 3)
  const rightLoad   = Math.round((frontR + midR + backR) / 3)

  const leftNodes = [
    { label: 'Front-L', pct: frontL },
    { label: 'Mid-L',   pct: midL },
    { label: 'Back-L',  pct: backL },
  ]
  const rightNodes = [
    { label: 'Front-R', pct: frontR },
    { label: 'Mid-R',   pct: midR },
    { label: 'Back-R',  pct: backR },
  ]

  return (
    <div
      className="overflow-hidden rounded-2xl border border-[#363739] bg-[#07080a]/95 backdrop-blur-md shadow-2xl key-shadow animate-hero-reveal"
      style={{ width: 176 }}
    >
      {/* Header */}
      <div className="flex items-center justify-between border-b border-[#363739] bg-[#111214] px-2.5 py-1.5">
        <div className="flex items-center gap-1.5">
          <span
            className={`h-1.5 w-1.5 rounded-full ${
              connected === 'live'
                ? 'animate-pulse bg-emerald-400'
                : connected === 'error'
                ? 'bg-rose-500'
                : 'animate-ping bg-amber-400'
            }`}
          />
          <span className="text-[10px] font-mono font-bold text-[#ff6363] tracking-wide">
            MAT PRESSURE
          </span>
        </div>
        {onClose && (
          <button
            type="button"
            onClick={onClose}
            className="text-[10px] text-[#6a6b6c] hover:text-white leading-none"
            title="Hide pressure window"
          >
            ✕
          </button>
        )}
      </div>

      {/* Dual-Foot Mat Topology Grid */}
      <div className="relative p-2 bg-[#0b0c0e]">
        {/* Center dashed divider */}
        <div className="absolute left-1/2 top-2 bottom-2 w-px -translate-x-1/2 border-l border-dashed border-[#363739]/80" />

        <div className="relative grid grid-cols-2 gap-2">
          {/* Left Track */}
          <div className="flex flex-col items-center gap-1.5">
            <span className="text-[8px] font-mono uppercase tracking-wider text-[#6a6b6c]">
              Left
            </span>
            {leftNodes.map((node) => (
              <div
                key={node.label}
                className="w-full rounded-lg border border-[#363739] bg-[#07080a] px-1.5 py-1 text-center transition-all duration-300"
                style={{
                  boxShadow:
                    node.pct > 20
                      ? `0 0 12px -2px rgba(255, 99, 99, ${node.pct / 100})`
                      : undefined,
                }}
              >
                <p className="text-[8px] text-[#6a6b6c] leading-tight">{node.label}</p>
                <p className={`font-mono text-[11px] font-bold leading-tight ${textColour(node.pct)}`}>
                  {node.pct}%
                </p>
              </div>
            ))}
          </div>

          {/* Right Track */}
          <div className="flex flex-col items-center gap-1.5">
            <span className="text-[8px] font-mono uppercase tracking-wider text-[#6a6b6c]">
              Right
            </span>
            {rightNodes.map((node) => (
              <div
                key={node.label}
                className="w-full rounded-lg border border-[#363739] bg-[#07080a] px-1.5 py-1 text-center transition-all duration-300"
                style={{
                  boxShadow:
                    node.pct > 20
                      ? `0 0 12px -2px rgba(99, 161, 255, ${node.pct / 100})`
                      : undefined,
                }}
              >
                <p className="text-[8px] text-[#6a6b6c] leading-tight">{node.label}</p>
                <p className={`font-mono text-[11px] font-bold leading-tight ${textColour(node.pct)}`}>
                  {node.pct}%
                </p>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Footer summary */}
      <div className="flex items-center justify-between border-t border-[#363739] bg-[#07080a] px-2.5 py-1 text-[9px] font-mono">
        <span className="text-[#9c9c9d]">
          Load <strong className={textColour(overallLoad)}>{overallLoad}%</strong>
        </span>
        <span className="text-[#9c9c9d]">
          <strong className="text-white">{leftLoad}</strong>L /{' '}
          <strong className="text-white">{rightLoad}</strong>R
        </span>
      </div>
    </div>
  )
}
