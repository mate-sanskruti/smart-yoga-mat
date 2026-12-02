/**
 * mlClassifier.ts
 * ──────────────────────────────────────────────────────────────────────────
 * Loads weights.json (exported by train_tfjs.py) and runs the MLP forward
 * pass in pure TypeScript — no TF.js required, zero compatibility issues.
 *
 * Architecture (inference-time, Dropout inactive):
 *   Input(132) → BatchNorm → Dense(256, relu) → Dense(128, relu)
 *              → Dense(64, relu) → Dense(5, softmax)
 *
 * Normalisation (must match Python training):
 *   • Translate all landmarks so hip midpoint = origin
 *   • Scale by torso height (shoulder-mid → left-hip distance)
 *   • Flatten [x, y, z, visibility] × 33 → Float32(132)
 */

import type { Landmark } from './drawPose'
import { emptyScores, POSE_CLASSES, POSE_META, type PoseClassId } from './landmarks'

const LEFT_SHOULDER    = 11
const RIGHT_SHOULDER   = 12
const LEFT_ELBOW       = 13
const RIGHT_ELBOW      = 14
const LEFT_WRIST       = 15
const RIGHT_WRIST      = 16
const LEFT_HIP         = 23
const RIGHT_HIP        = 24
const LEFT_KNEE        = 25
const RIGHT_KNEE       = 26
const LEFT_ANKLE       = 27
const RIGHT_ANKLE      = 28
const LEFT_FOOT_INDEX  = 31
const RIGHT_FOOT_INDEX = 32

const WEIGHTS_URL = '/pose_model/weights.json'

// Build reverse map: modelClass (Sanskrit) → PoseClassId
const MODEL_CLASS_TO_ID: Record<string, PoseClassId> = Object.fromEntries(
  POSE_CLASSES.map((id) => [POSE_META[id].modelClass, id])
)

type Pt3D = { x: number; y: number; z: number }

function dist3D(a: Pt3D, b: Pt3D): number {
  const dx = a.x - b.x
  const dy = a.y - b.y
  const dz = a.z - b.z
  return Math.sqrt(dx * dx + dy * dy + dz * dz)
}

function angle3D(a: Pt3D, b: Pt3D, c: Pt3D): number {
  const bax = a.x - b.x, bay = a.y - b.y, baz = a.z - b.z
  const bcx = c.x - b.x, bcy = c.y - b.y, bcz = c.z - b.z
  const magBA = Math.sqrt(bax * bax + bay * bay + baz * baz)
  const magBC = Math.sqrt(bcx * bcx + bcy * bcy + bcz * bcz)
  if (magBA < 1e-6 || magBC < 1e-6) return 0.5
  const dot = (bax * bcx + bay * bcy + baz * bcz) / (magBA * magBC)
  const clamped = Math.max(-1, Math.min(1, dot))
  return Math.acos(clamped) / Math.PI
}

// ── types matching the JSON export ───────────────────────────────────────────
type BnLayer = {
  type: 'batchnorm'
  gamma: number[]
  beta: number[]
  mean: number[]
  variance: number[]
  epsilon: number
}
type DenseLayer = {
  type: 'dense'
  activation: 'relu' | 'softmax' | string
  kernel: number[][]   // [in, out]
  bias: number[]       // [out]
}
type LayerSpec = BnLayer | DenseLayer

type WeightsJson = {
  inputDim: number
  outputDim: number
  classes: string[]
  layers: LayerSpec[]
}

// ── feature extraction (158-dim Kinematic Feature Vector) ─────────────────────
function buildFeatureVector(landmarks: Landmark[]): Float32Array {
  const out = new Float32Array(158)
  if (landmarks.length < 33) return out

  const lhx = landmarks[LEFT_HIP].x,       lhy = landmarks[LEFT_HIP].y,       lhz = landmarks[LEFT_HIP].z ?? 0
  const rhx = landmarks[RIGHT_HIP].x,      rhy = landmarks[RIGHT_HIP].y,      rhz = landmarks[RIGHT_HIP].z ?? 0
  const lsx = landmarks[LEFT_SHOULDER].x,  lsy = landmarks[LEFT_SHOULDER].y,  lsz = landmarks[LEFT_SHOULDER].z ?? 0
  const rsx = landmarks[RIGHT_SHOULDER].x, rsy = landmarks[RIGHT_SHOULDER].y, rsz = landmarks[RIGHT_SHOULDER].z ?? 0

  const hipX = (lhx + rhx) / 2, hipY = (lhy + rhy) / 2, hipZ = (lhz + rhz) / 2
  const shX  = (lsx + rsx) / 2, shY  = (lsy + rsy) / 2, shZ  = (lsz + rsz) / 2

  const dx = shX - lhx, dy = shY - lhy, dz = shZ - lhz
  const scale = Math.max(Math.sqrt(dx * dx + dy * dy + dz * dz), 1e-6)

  const pts: Pt3D[] = new Array(33)

  for (let i = 0; i < 33; i++) {
    const lm   = landmarks[i]
    const base = i * 4
    const nx   = ((lm.x ?? 0) - hipX) / scale
    const ny   = ((lm.y ?? 0) - hipY) / scale
    const nz   = ((lm.z ?? 0) - hipZ) / scale
    out[base]     = nx
    out[base + 1] = ny
    out[base + 2] = nz
    out[base + 3] = lm.visibility ?? 1
    pts[i] = { x: nx, y: ny, z: nz }
  }

  // 16 Key Anatomical 3D Joint Angles (normalized 0 to 1)
  out[132] = angle3D(pts[LEFT_SHOULDER], pts[LEFT_ELBOW], pts[LEFT_WRIST])       // Left Elbow
  out[133] = angle3D(pts[RIGHT_SHOULDER], pts[RIGHT_ELBOW], pts[RIGHT_WRIST])    // Right Elbow
  out[134] = angle3D(pts[LEFT_ELBOW], pts[LEFT_SHOULDER], pts[LEFT_HIP])        // Left Shoulder
  out[135] = angle3D(pts[RIGHT_ELBOW], pts[RIGHT_SHOULDER], pts[RIGHT_HIP])     // Right Shoulder
  out[136] = angle3D(pts[LEFT_SHOULDER], pts[LEFT_HIP], pts[LEFT_KNEE])         // Left Hip
  out[137] = angle3D(pts[RIGHT_SHOULDER], pts[RIGHT_HIP], pts[RIGHT_KNEE])       // Right Hip
  out[138] = angle3D(pts[LEFT_HIP], pts[LEFT_KNEE], pts[LEFT_ANKLE])            // Left Knee
  out[139] = angle3D(pts[RIGHT_HIP], pts[RIGHT_KNEE], pts[RIGHT_ANKLE])          // Right Knee
  out[140] = angle3D(pts[LEFT_KNEE], pts[LEFT_ANKLE], pts[LEFT_FOOT_INDEX])     // Left Ankle
  out[141] = angle3D(pts[RIGHT_KNEE], pts[RIGHT_ANKLE], pts[RIGHT_FOOT_INDEX])  // Right Ankle
  out[142] = angle3D(pts[RIGHT_SHOULDER], pts[LEFT_SHOULDER], pts[LEFT_ELBOW]) // Left Arm Across
  out[143] = angle3D(pts[LEFT_SHOULDER], pts[RIGHT_SHOULDER], pts[RIGHT_ELBOW])// Right Arm Across
  out[144] = angle3D(pts[RIGHT_HIP], pts[LEFT_HIP], pts[LEFT_KNEE])             // Left Leg Open
  out[145] = angle3D(pts[LEFT_HIP], pts[RIGHT_HIP], pts[RIGHT_KNEE])            // Right Leg Open

  const shoC = {
    x: (pts[LEFT_SHOULDER].x + pts[RIGHT_SHOULDER].x) / 2,
    y: (pts[LEFT_SHOULDER].y + pts[RIGHT_SHOULDER].y) / 2,
    z: (pts[LEFT_SHOULDER].z + pts[RIGHT_SHOULDER].z) / 2
  }
  const hipC = {
    x: (pts[LEFT_HIP].x + pts[RIGHT_HIP].x) / 2,
    y: (pts[LEFT_HIP].y + pts[RIGHT_HIP].y) / 2,
    z: (pts[LEFT_HIP].z + pts[RIGHT_HIP].z) / 2
  }
  
  out[146] = angle3D(shoC, hipC, { x: hipC.x, y: hipC.y - 1.0, z: hipC.z })     // Torso vertical tilt
  out[147] = angle3D(pts[RIGHT_HIP], pts[LEFT_HIP], { x: pts[LEFT_HIP].x + 1.0, y: pts[LEFT_HIP].y, z: pts[LEFT_HIP].z }) // Pelvis horizontal tilt

  // 10 Scale-Invariant Distance Ratios
  const shoW = Math.max(dist3D(pts[LEFT_SHOULDER], pts[RIGHT_SHOULDER]), 0.05)
  const hipW = Math.max(dist3D(pts[LEFT_HIP], pts[RIGHT_HIP]), 0.05)

  out[148] = dist3D(pts[LEFT_WRIST], pts[RIGHT_WRIST]) / shoW                   // Hands separation
  out[149] = dist3D(pts[LEFT_ANKLE], pts[RIGHT_ANKLE]) / hipW                   // Feet stance width
  out[150] = dist3D(pts[LEFT_KNEE], pts[RIGHT_KNEE]) / hipW                     // Knees stance width
  out[151] = dist3D(pts[LEFT_WRIST], pts[LEFT_SHOULDER])                        // Left arm span
  out[152] = dist3D(pts[RIGHT_WRIST], pts[RIGHT_SHOULDER])                      // Right arm span
  out[153] = dist3D(pts[LEFT_WRIST], pts[LEFT_HIP])                             // Left hand to hip
  out[154] = dist3D(pts[RIGHT_WRIST], pts[RIGHT_HIP])                            // Right hand to hip
  out[155] = dist3D(pts[LEFT_ANKLE], pts[LEFT_HIP])                             // Left leg extension
  out[156] = dist3D(pts[RIGHT_ANKLE], pts[RIGHT_HIP])                           // Right leg extension
  
  const ankleCY = (pts[LEFT_ANKLE].y + pts[RIGHT_ANKLE].y) / 2
  out[157] = hipC.y - ankleCY                                                   // Hip relative vertical elevation

  return out
}

// ── forward pass helpers ──────────────────────────────────────────────────────
function applyBatchNorm(x: Float32Array, layer: BnLayer): Float32Array {
  const out = new Float32Array(x.length)
  for (let i = 0; i < x.length; i++) {
    const xhat = (x[i] - layer.mean[i]) / Math.sqrt(layer.variance[i] + layer.epsilon)
    out[i] = layer.gamma[i] * xhat + layer.beta[i]
  }
  return out
}

function applyDense(x: Float32Array, layer: DenseLayer): Float32Array {
  const inDim  = layer.kernel.length
  const outDim = layer.bias.length
  const out    = new Float32Array(outDim)

  for (let j = 0; j < outDim; j++) {
    let sum = layer.bias[j]
    for (let i = 0; i < inDim; i++) {
      sum += x[i] * layer.kernel[i][j]
    }
    if (layer.activation === 'relu') {
      out[j] = sum > 0 ? sum : 0
    } else {
      out[j] = sum  // softmax applied afterwards
    }
  }

  if (layer.activation === 'softmax') {
    const max = Math.max(...out)
    let sum = 0
    for (let j = 0; j < outDim; j++) { out[j] = Math.exp(out[j] - max); sum += out[j] }
    for (let j = 0; j < outDim; j++) { out[j] /= sum }
  }

  return out
}

// ── classifier class ──────────────────────────────────────────────────────────
export type ClassifyResult = {
  scores: Record<PoseClassId, number>
  label:  PoseClassId | null
  confidence: number
}

export class MlPoseClassifier {
  private layers:  LayerSpec[]   = []
  /** Ordered list of PoseClassId values matching the weights.json output indices */
  private idOrder: PoseClassId[] = []
  private loading  = false
  private loadError: string | null  = null

  get isReady():  boolean       { return this.layers.length > 0 }
  get error():    string | null { return this.loadError }

  async load(): Promise<void> {
    if (this.isReady || this.loading) return
    this.loading   = true
    this.loadError = null
    try {
      const res = await fetch(WEIGHTS_URL)
      if (!res.ok) throw new Error(`weights.json fetch failed: ${res.status}`)
      const json = await res.json() as WeightsJson

      // Map each Sanskrit class name → PoseClassId
      this.idOrder = json.classes.map((cls) => {
        const id = MODEL_CLASS_TO_ID[cls]
        if (!id) throw new Error(`Unknown model class: "${cls}"`)
        return id
      })
      this.layers = json.layers
    } catch (err) {
      this.loadError = err instanceof Error ? err.message : String(err)
    } finally {
      this.loading = false
    }
  }

  classify(landmarks: Landmark[]): ClassifyResult {
    const empty: ClassifyResult = { scores: emptyScores(), label: null, confidence: 0 }
    if (!this.isReady || this.idOrder.length === 0) return empty

    let x = buildFeatureVector(landmarks)

    for (const layer of this.layers) {
      if (layer.type === 'batchnorm') {
        x = applyBatchNorm(x, layer)
      } else if (layer.type === 'dense') {
        x = applyDense(x, layer)
      }
    }

    const scores  = emptyScores()
    let best: PoseClassId | null = null
    let bestProb  = 0

    for (let i = 0; i < this.idOrder.length; i++) {
      const id = this.idOrder[i]
      const p  = x[i] ?? 0
      scores[id] = p
      if (p > bestProb) { bestProb = p; best = id }
    }

    return {
      scores,
      label:      bestProb >= 0.22 ? best : null,
      confidence: bestProb,
    }
  }

  // No-op — pure TS, nothing to dispose
  dispose(): void {}
}
