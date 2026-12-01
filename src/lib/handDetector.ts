import { FilesetResolver, HandLandmarker } from '@mediapipe/tasks-vision'

export interface Landmark {
  x: number
  y: number
  z: number
}

let landmarker: HandLandmarker | null = null

/**
 * Charge le modèle de détection de main (HandLandmarker) et son runtime WASM.
 * Les fichiers sont servis localement (donc disponibles hors ligne une fois
 * mis en cache par le Service Worker).
 */
export async function loadHandLandmarker(): Promise<HandLandmarker> {
  if (landmarker) return landmarker

  // Important : pas de slash final ici. `FilesetResolver.forVisionTasks` ajoute
  // lui-même un `/` avant le nom du fichier. Avec `/wasm/` on obtiendrait
  // `/wasm//vision_wasm_internal.js` (double slash) : ça passe en ligne (le
  // serveur normalise) mais plus hors ligne, car le Service Worker ne retrouve
  // pas l'entrée pré-cachée `wasm/vision_wasm_internal.js`.
  const wasmBase = new URL('/wasm', window.location.origin).toString()
  const modelUrl = new URL('/models/hand_landmarker.task', window.location.origin).toString()

  const vision = await FilesetResolver.forVisionTasks(wasmBase)

  const create = (delegate: 'GPU' | 'CPU') =>
    HandLandmarker.createFromOptions(vision, {
      baseOptions: { modelAssetPath: modelUrl, delegate },
      runningMode: 'VIDEO',
      numHands: 1,
    })

  // GPU quand c'est possible, sinon repli sur CPU.
  try {
    landmarker = await create('GPU')
  } catch {
    landmarker = await create('CPU')
  }

  return landmarker
}

/**
 * Détecte la main dans la frame vidéo courante.
 * Retourne la liste des mains (chaque main = 21 points) ou null.
 */
export function detectHands(video: HTMLVideoElement): Landmark[][] | null {
  if (!landmarker) return null
  if (video.readyState < 2) return null
  const result = landmarker.detectForVideo(video, performance.now())
  return (result.landmarks ?? []) as Landmark[][]
}
