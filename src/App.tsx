import { useEffect, useRef, useState } from 'react'
import { useCamera } from './hooks/useCamera'
import { useInstallPrompt } from './hooks/useInstallPrompt'
import { loadHandLandmarker, detectHands, type Landmark } from './lib/handDetector'
import { countFingers } from './lib/countFingers'
import './App.css'

type ModelState = 'loading' | 'ready' | 'error'

const CONNECTIONS: Array<[number, number]> = [
  [0, 1], [1, 2], [2, 3], [3, 4],
  [0, 5], [5, 6], [6, 7], [7, 8],
  [5, 9], [9, 10], [10, 11], [11, 12],
  [9, 13], [13, 14], [14, 15], [15, 16],
  [13, 17], [17, 18], [18, 19], [19, 20],
  [0, 17],
]

export default function App() {
  const {
    videoRef,
    start,
    switchCamera,
    status: camStatus,
    error: camError,
    facingMode,
    canSwitch,
  } = useCamera()
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const { canInstall, promptInstall } = useInstallPrompt()
  const [modelState, setModelState] = useState<ModelState>('loading')
  const [modelError, setModelError] = useState<string | null>(null)
  const [count, setCount] = useState<number | null>(null)
  const countRef = useRef<number | null>(null)

  useEffect(() => {
    let cancelled = false
    loadHandLandmarker()
      .then(() => {
        if (!cancelled) setModelState('ready')
      })
      .catch((e) => {
        if (!cancelled) {
          setModelError(e instanceof Error ? e.message : String(e))
          setModelState('error')
        }
      })
    return () => {
      cancelled = true
    }
  }, [])

  useEffect(() => {
    if (camStatus !== 'active' || modelState !== 'ready') return

    let raf = 0
    const loop = () => {
      const video = videoRef.current
      const canvas = canvasRef.current
      if (video && canvas && video.videoWidth > 0) {
        const ctx = canvas.getContext('2d')
        if (ctx) {
          const boxW = canvas.clientWidth
          const boxH = canvas.clientHeight
          const dpr = window.devicePixelRatio || 1
          if (
            canvas.width !== Math.round(boxW * dpr) ||
            canvas.height !== Math.round(boxH * dpr)
          ) {
            canvas.width = Math.round(boxW * dpr)
            canvas.height = Math.round(boxH * dpr)
          }
          ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
          ctx.clearRect(0, 0, boxW, boxH)

          const hands = detectHands(video)
          if (hands && hands.length > 0) {
            const landmarks = hands[0]
            const newCount = countFingers(landmarks)
            if (newCount !== countRef.current) {
              countRef.current = newCount
              setCount(newCount)
            }
            drawHand(ctx, landmarks, video.videoWidth, video.videoHeight, boxW, boxH)
          } else if (countRef.current !== null) {
            countRef.current = null
            setCount(null)
          }
        }
      }
      raf = requestAnimationFrame(loop)
    }
    raf = requestAnimationFrame(loop)
    return () => cancelAnimationFrame(raf)
  }, [camStatus, modelState, videoRef])

  return (
    <div className="app">
      <div className={`stage${facingMode === 'user' ? ' mirrored' : ''}`}>
        <video ref={videoRef} className="video" playsInline muted autoPlay />
        <canvas ref={canvasRef} className="overlay" />

        <div className="hud">
          <div className="count">{count === null ? '—' : count}</div>
          <div className="count-label">
            {count === null ? 'Montrez votre main' : count <= 1 ? 'doigt' : 'doigts'}
          </div>
        </div>

        {camStatus === 'active' && canSwitch && (
          <button
            className="switch-btn"
            onClick={switchCamera}
            title="Basculer entre caméra avant / arrière"
            aria-label="Basculer la caméra"
          >
            🔄
          </button>
        )}

        {canInstall && (
          <button className="install-btn" onClick={promptInstall}>
            ⬇️ Installer l'app
          </button>
        )}

        {camStatus !== 'active' && (
          <div className="controls">
            <button className="btn" onClick={() => start(facingMode)} disabled={camStatus === 'starting'}>
              {camStatus === 'starting' ? 'Démarrage…' : '📷 Activer la caméra'}
            </button>
            {camError && <p className="error">{camError}</p>}
          </div>
        )}

        <div className="status">
          {modelState === 'loading' && <span>Chargement du modèle IA…</span>}
          {modelState === 'error' && <span className="error">Erreur modèle : {modelError}</span>}
          {modelState === 'ready' && camStatus !== 'active' && <span>Modèle prêt ✓</span>}
          {modelState === 'ready' && camStatus === 'active' && <span>Analyse en cours…</span>}
        </div>
      </div>
    </div>
  )
}

function drawHand(
  ctx: CanvasRenderingContext2D,
  landmarks: Landmark[],
  videoW: number,
  videoH: number,
  boxW: number,
  boxH: number,
) {
  // Reproduit le cadrage "object-fit: cover" de la vidéo pour que les points
  // s'alignent sur l'image affichée.
  const scale = Math.max(boxW / videoW, boxH / videoH)
  const dispW = videoW * scale
  const dispH = videoH * scale
  const offX = (dispW - boxW) / 2
  const offY = (dispH - boxH) / 2
  const px = (n: number) => n * dispW - offX
  const py = (n: number) => n * dispH - offY

  ctx.strokeStyle = '#4ade80'
  ctx.lineWidth = 3
  ctx.lineCap = 'round'
  ctx.lineJoin = 'round'

  for (const [a, b] of CONNECTIONS) {
    const p1 = landmarks[a]
    const p2 = landmarks[b]
    if (!p1 || !p2) continue
    ctx.beginPath()
    ctx.moveTo(px(p1.x), py(p1.y))
    ctx.lineTo(px(p2.x), py(p2.y))
    ctx.stroke()
  }

  ctx.fillStyle = '#ffffff'
  for (const p of landmarks) {
    ctx.beginPath()
    ctx.arc(px(p.x), py(p.y), 4, 0, Math.PI * 2)
    ctx.fill()
  }
}
