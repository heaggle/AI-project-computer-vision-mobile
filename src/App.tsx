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

// --- Balle : physique simple ---
const BALL_RADIUS = 18      // rayon (px)
const REPEL_RADIUS = 48     // distance à laquelle la main commence à repousser
const REPEL_STRENGTH = 3.2  // force de répulsion
const FRICTION = 0.94       // frottement (par frame de référence)
const GRAVITY = 0.16        // légère gravité pour que la balle repose en bas
const MAX_SPEED = 34        // vitesse max (px/frame de référence)
const RESTITUTION = 0.8     // rebond sur les bords

// Points de la main utilisés pour la collision :
// bouts des doigts (4, 8, 12, 16, 20) + paume (5, 9, 13, 17) + poignet (0).
const COLLISION_POINTS = [4, 8, 12, 16, 20, 0, 5, 9, 13, 17]

interface Ball {
  x: number
  y: number
  vx: number
  vy: number
  touch: number // 0..1 : intensité du flash quand la balle est touchée
}

interface Projector {
  px: (n: number) => number
  py: (n: number) => number
}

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
  const [score, setScore] = useState(0)
  const touchingRef = useRef(false)

  // État de la balle, conservé entre les frames.
  const ballRef = useRef<Ball | null>(null)
  const lastTimeRef = useRef<number>(0)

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
    const loop = (now: number) => {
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

          // Delta temps en « frames de référence » (1 ≈ 60 fps), borné pour
          // éviter les sauts après une mise en veille.
          let dt = 1
          if (lastTimeRef.current > 0) {
            dt = Math.min((now - lastTimeRef.current) / 16.67, 2.5)
          }
          lastTimeRef.current = now

          const projector = makeProjector(
            video.videoWidth,
            video.videoHeight,
            boxW,
            boxH,
          )

          // Balle : initialisation (centre) si besoin.
          if (!ballRef.current) {
            ballRef.current = {
              x: boxW / 2,
              y: boxH * 0.35,
              vx: 0,
              vy: 0,
              touch: 0,
            }
          }

          const hands = detectHands(video)
          const landmarks = hands && hands.length > 0 ? hands[0] : null

          if (landmarks) {
            const newCount = countFingers(landmarks)
            if (newCount !== countRef.current) {
              countRef.current = newCount
              setCount(newCount)
            }
            drawHand(ctx, landmarks, projector)
          } else if (countRef.current !== null) {
            countRef.current = null
            setCount(null)
          }

          // Physique de la balle (la main la repousse si elle est détectée).
          const touched = stepBall(ballRef.current, landmarks, projector, dt, boxW, boxH)

          // Compteur de touches : +1 à chaque nouveau contact (on évite de
          // compter chaque frame d'un même contact continu).
          if (touched && !touchingRef.current) {
            touchingRef.current = true
            setScore((s) => s + 1)
          } else if (!touched) {
            touchingRef.current = false
          }

          drawBall(ctx, ballRef.current)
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

        <div className="score" title="Nombre de fois où la balle a été touchée">
          Touches · {score}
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

/**
 * Reproduit le cadrage "object-fit: cover" de la vidéo pour que les points
 * (et la balle) s'alignent sur l'image affichée.
 */
function makeProjector(
  videoW: number,
  videoH: number,
  boxW: number,
  boxH: number,
): Projector {
  const scale = Math.max(boxW / videoW, boxH / videoH)
  const dispW = videoW * scale
  const dispH = videoH * scale
  const offX = (dispW - boxW) / 2
  const offY = (dispH - boxH) / 2
  return {
    px: (n: number) => n * dispW - offX,
    py: (n: number) => n * dispH - offY,
  }
}

function drawHand(
  ctx: CanvasRenderingContext2D,
  landmarks: Landmark[],
  proj: Projector,
) {
  ctx.strokeStyle = '#4ade80'
  ctx.lineWidth = 3
  ctx.lineCap = 'round'
  ctx.lineJoin = 'round'

  for (const [a, b] of CONNECTIONS) {
    const p1 = landmarks[a]
    const p2 = landmarks[b]
    if (!p1 || !p2) continue
    ctx.beginPath()
    ctx.moveTo(proj.px(p1.x), proj.py(p1.y))
    ctx.lineTo(proj.px(p2.x), proj.py(p2.y))
    ctx.stroke()
  }

  ctx.fillStyle = '#ffffff'
  for (const p of landmarks) {
    ctx.beginPath()
    ctx.arc(proj.px(p.x), proj.py(p.y), 4, 0, Math.PI * 2)
    ctx.fill()
  }
}

/**
 * Fait avancer la balle d'un pas : frottement, gravité, répulsion par la main,
 * limite de vitesse, puis rebond sur les bords.
 */
function stepBall(
  ball: Ball,
  landmarks: Landmark[] | null,
  proj: Projector | null,
  dt: number,
  boxW: number,
  boxH: number,
): boolean {
  let touched = false

  // Frottement (ralentit la balle au fil du temps).
  const f = Math.pow(FRICTION, dt)
  ball.vx *= f
  ball.vy *= f

  // Répulsion : chaque point de la main proche pousse la balle vers l'extérieur.
  if (landmarks && landmarks.length >= 21 && proj) {
    for (const idx of COLLISION_POINTS) {
      const lx = proj.px(landmarks[idx].x)
      const ly = proj.py(landmarks[idx].y)
      let dx = ball.x - lx
      let dy = ball.y - ly
      let dist = Math.hypot(dx, dy)

      if (dist < REPEL_RADIUS) {
        touched = true
        if (dist < 0.001) {
          dx = 0
          dy = -1
          dist = 1
        }
        // Plus la main est proche, plus la poussée est forte (quadratique).
        const overlap = 1 - dist / REPEL_RADIUS
        const force = REPEL_STRENGTH * overlap * overlap * dt
        ball.vx += (dx / dist) * force
        ball.vy += (dy / dist) * force
      }
    }
  }

  // Gravité légère.
  ball.vy += GRAVITY * dt

  // Limite de vitesse.
  const speed = Math.hypot(ball.vx, ball.vy)
  if (speed > MAX_SPEED) {
    ball.vx = (ball.vx / speed) * MAX_SPEED
    ball.vy = (ball.vy / speed) * MAX_SPEED
  }

  // Intégration.
  ball.x += ball.vx * dt
  ball.y += ball.vy * dt

  // Rebond sur les bords.
  if (ball.x < BALL_RADIUS) {
    ball.x = BALL_RADIUS
    ball.vx = Math.abs(ball.vx) * RESTITUTION
  } else if (ball.x > boxW - BALL_RADIUS) {
    ball.x = boxW - BALL_RADIUS
    ball.vx = -Math.abs(ball.vx) * RESTITUTION
  }
  if (ball.y < BALL_RADIUS) {
    ball.y = BALL_RADIUS
    ball.vy = Math.abs(ball.vy) * RESTITUTION
  } else if (ball.y > boxH - BALL_RADIUS) {
    ball.y = boxH - BALL_RADIUS
    if (Math.abs(ball.vy) < 2) ball.vy = 0
    else ball.vy = -Math.abs(ball.vy) * RESTITUTION
  }

  // Flash : monte au contact, puis s'estompe progressivement.
  if (touched) {
    ball.touch = Math.min(1, ball.touch + 0.3 * dt)
  } else {
    ball.touch = Math.max(0, ball.touch - 0.05 * dt)
  }

  return touched
}

function drawBall(ctx: CanvasRenderingContext2D, ball: Ball) {
  ctx.save()

  // Couleur : rouge au repos, ambre quand la balle vient d'être touchée.
  const t = Math.min(1, Math.max(0, ball.touch))
  const light = mixColor(BALL_COLOR_LIGHT, FLASH_COLOR_LIGHT, t)
  const main = mixColor(BALL_COLOR_MAIN, FLASH_COLOR_MAIN, t)

  // Ombre portée.
  ctx.beginPath()
  ctx.arc(ball.x, ball.y + 4, BALL_RADIUS, 0, Math.PI * 2)
  ctx.fillStyle = 'rgba(0, 0, 0, 0.25)'
  ctx.fill()

  // Corps de la balle.
  const gradient = ctx.createRadialGradient(
    ball.x - 6,
    ball.y - 6,
    4,
    ball.x,
    ball.y,
    BALL_RADIUS,
  )
  gradient.addColorStop(0, light)
  gradient.addColorStop(1, main)
  ctx.beginPath()
  ctx.arc(ball.x, ball.y, BALL_RADIUS, 0, Math.PI * 2)
  ctx.fillStyle = gradient
  ctx.fill()

  // Reflet.
  ctx.beginPath()
  ctx.arc(ball.x - 6, ball.y - 7, 5, 0, Math.PI * 2)
  ctx.fillStyle = 'rgba(255, 255, 255, 0.55)'
  ctx.fill()

  ctx.restore()
}

type RGB = [number, number, number]

// Rouge (repos) et ambre (touché) pour la balle.
const BALL_COLOR_LIGHT: RGB = [252, 165, 165] // #fca5a5
const BALL_COLOR_MAIN: RGB = [239, 68, 68] // #ef4444
const FLASH_COLOR_LIGHT: RGB = [253, 230, 138] // #fde68a
const FLASH_COLOR_MAIN: RGB = [245, 158, 11] // #f59e0b

function mixColor(a: RGB, b: RGB, t: number): string {
  const r = Math.round(a[0] + (b[0] - a[0]) * t)
  const g = Math.round(a[1] + (b[1] - a[1]) * t)
  const bl = Math.round(a[2] + (b[2] - a[2]) * t)
  return `rgb(${r}, ${g}, ${bl})`
}
