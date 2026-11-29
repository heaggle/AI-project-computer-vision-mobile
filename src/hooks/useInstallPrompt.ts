import { useEffect, useState } from 'react'

/**
 * Événement non-standard `beforeinstallprompt` exposé par Chromium.
 * Il doit être intercepté pour déclencher soi-même l'invite d'installation.
 */
interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>
}

interface NavigatorStandalone extends Navigator {
  standalone?: boolean
}

/**
 * Détecte si l'app peut être installée (Chromium) et fournit une fonction
 * pour lancer l'invite d'installation. Sur iOS/Safari, `beforeinstallprompt`
 * n'existe pas : l'installation se fait manuellement via « Partager →
 * Sur l'écran d'accueil ».
 */
export function useInstallPrompt() {
  const [installEvent, setInstallEvent] = useState<BeforeInstallPromptEvent | null>(null)
  const [isStandalone, setIsStandalone] = useState(false)

  useEffect(() => {
    // Déjà lancé comme PWA installée ? (Android / desktop / iOS)
    const mq = window.matchMedia('(display-mode: standalone)')
    const nav = navigator as NavigatorStandalone
    setIsStandalone(mq.matches || nav.standalone === true)

    const onBeforeInstallPrompt = (e: Event) => {
      e.preventDefault()
      setInstallEvent(e as BeforeInstallPromptEvent)
    }

    const onAppInstalled = () => {
      setIsStandalone(true)
      setInstallEvent(null)
    }

    window.addEventListener('beforeinstallprompt', onBeforeInstallPrompt)
    window.addEventListener('appinstalled', onAppInstalled)

    return () => {
      window.removeEventListener('beforeinstallprompt', onBeforeInstallPrompt)
      window.removeEventListener('appinstalled', onAppInstalled)
    }
  }, [])

  const promptInstall = async () => {
    if (!installEvent) return
    await installEvent.prompt()
    await installEvent.userChoice
    setInstallEvent(null)
  }

  return {
    canInstall: installEvent !== null && !isStandalone,
    isInstalled: isStandalone,
    promptInstall,
  }
}
