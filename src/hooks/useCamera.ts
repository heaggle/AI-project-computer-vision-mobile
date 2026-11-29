import { useCallback, useEffect, useRef, useState } from 'react'

export type CameraStatus = 'idle' | 'starting' | 'active' | 'error'
export type FacingMode = 'user' | 'environment'

export function useCamera() {
  const videoRef = useRef<HTMLVideoElement>(null)
  const streamRef = useRef<MediaStream | null>(null)
  const [status, setStatus] = useState<CameraStatus>('idle')
  const [error, setError] = useState<string | null>(null)
  const [facingMode, setFacingMode] = useState<FacingMode>('environment')
  const [videoDevices, setVideoDevices] = useState<MediaDeviceInfo[]>([])

  const stop = useCallback(() => {
    streamRef.current?.getTracks().forEach((track) => track.stop())
    streamRef.current = null
    if (videoRef.current) {
      videoRef.current.srcObject = null
    }
    setStatus('idle')
  }, [])

  const refreshDevices = useCallback(async () => {
    if (!navigator.mediaDevices?.enumerateDevices) return
    try {
      const all = await navigator.mediaDevices.enumerateDevices()
      setVideoDevices(all.filter((d) => d.kind === 'videoinput'))
    } catch {
      // On ignore : la liste servira au prochain démarrage.
    }
  }, [])

  const start = useCallback(
    async (facing: FacingMode) => {
      setStatus('starting')
      setError(null)

      // On coupe l'éventuel flux actif avant d'en ouvrir un nouveau.
      streamRef.current?.getTracks().forEach((track) => track.stop())
      streamRef.current = null

      try {
        if (!navigator.mediaDevices?.getUserMedia) {
          throw new Error("Caméra indisponible (contexte non sécurisé ? Utilisez HTTPS ou localhost).")
        }
        const stream = await navigator.mediaDevices.getUserMedia({
          video: {
            facingMode: { ideal: facing },
            width: { ideal: 1280 },
            height: { ideal: 720 },
          },
          audio: false,
        })
        streamRef.current = stream
        if (videoRef.current) {
          videoRef.current.srcObject = stream
          await videoRef.current.play()
        }
        setStatus('active')
        void refreshDevices()
      } catch (e) {
        setError(e instanceof Error ? e.message : String(e))
        setStatus('error')
      }
    },
    [refreshDevices],
  )

  const switchCamera = useCallback(() => {
    const next: FacingMode = facingMode === 'environment' ? 'user' : 'environment'
    setFacingMode(next)
    void start(next)
  }, [facingMode, start])

  // Détecte les caméras disponibles dès que possible (libellés vides tant
  // que la permission n'est pas accordée, mais la liste est déjà exacte).
  useEffect(() => {
    void refreshDevices()
  }, [refreshDevices])

  useEffect(() => stop, [stop])

  return {
    videoRef,
    start,
    stop,
    switchCamera,
    status,
    error,
    facingMode,
    canSwitch: videoDevices.length > 1,
  }
}
