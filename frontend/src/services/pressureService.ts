// ─── Pressure Service ─────────────────────────────────────────────────────
// Subscribes to the Firebase Realtime Database path /pressure.
// Waits for anonymous auth sign-in before attaching the listener so that
// the "auth != null" security rule is satisfied.
//
// Expected ESP data shape in Firebase:
//
//   pressure/
//     front/
//       fsr1: <number 0-1023>
//       fsr2: <number 0-1023>
//     middle/
//       fsr1: <number 0-1023>
//       fsr2: <number 0-1023>
//     back/
//       fsr1: <number 0-1023>
//       fsr2: <number 0-1023>

import { ref, onValue, off, type DatabaseReference } from 'firebase/database'
import { onAuthStateChanged } from 'firebase/auth'
import { db, auth } from '../lib/firebase'

export interface RegionData {
  fsr1: number   // raw ADC value 0–1023
  fsr2: number
}

export interface PressureSnapshot {
  front: RegionData
  middle: RegionData
  back: RegionData
  updatedAt: number  // Date.now() when we received this update
}

const DEFAULT_REGION: RegionData = { fsr1: 0, fsr2: 0 }

export const DEFAULT_SNAPSHOT: PressureSnapshot = {
  front: { ...DEFAULT_REGION },
  middle: { ...DEFAULT_REGION },
  back: { ...DEFAULT_REGION },
  updatedAt: 0,
}

function parseRegion(raw: unknown): RegionData {
  if (raw && typeof raw === 'object') {
    const r = raw as Record<string, unknown>
    return {
      fsr1: typeof r['fsr1'] === 'number' ? Math.max(0, Math.min(1023, Math.round(r['fsr1']))) : 0,
      fsr2: typeof r['fsr2'] === 'number' ? Math.max(0, Math.min(1023, Math.round(r['fsr2']))) : 0,
    }
  }
  return { ...DEFAULT_REGION }
}

/**
 * Subscribe to live pressure data from Firebase.
 * Waits for anonymous auth before attaching the realtime listener.
 * Returns an unsubscribe function — call it on component unmount.
 */
export function subscribePressure(
  callback: (snapshot: PressureSnapshot) => void,
  onError?: (err: Error) => void,
): () => void {
  let dbRef: DatabaseReference | null = null
  let unsubDb: (() => void) | null = null

  // Wait for auth state — anonymous sign-in must complete first
  const unsubAuth = onAuthStateChanged(auth, (user) => {
    if (!user) return   // not signed in yet — wait for the next callback

    // Auth ready — now safe to attach the database listener
    try {
      dbRef = ref(db, 'pressure')

      onValue(
        dbRef,
        (snap) => {
          const val = snap.val() as Record<string, unknown> | null

          if (!val) {
            callback({ ...DEFAULT_SNAPSHOT, updatedAt: Date.now() })
            return
          }

          // Note: middle FSR1 and FSR2 are physically swapped on the mat — swap values back here
          const rawMiddle = parseRegion(val['middle'])
          callback({
            front: parseRegion(val['front']),
            middle: { fsr1: rawMiddle.fsr2, fsr2: rawMiddle.fsr1 },
            back: parseRegion(val['back']),
            updatedAt: Date.now(),
          })
        },
        (err) => {
          onError?.(err)
        },
      )

      unsubDb = () => { if (dbRef) off(dbRef) }
    } catch (err) {
      onError?.(err instanceof Error ? err : new Error(String(err)))
    }
  })

  // Return combined unsubscribe
  return () => {
    unsubAuth()
    unsubDb?.()
  }
}
