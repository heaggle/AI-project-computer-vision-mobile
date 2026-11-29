import type { Landmark } from './handDetector'

function distance(a: Landmark, b: Landmark): number {
  return Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z)
}

// Indices MediaPipe des 21 points de la main :
//  0 = poignet, 1-4 = pouce, 5-8 = index, 9-12 = majeur,
// 13-16 = annulaire, 17-20 = auriculaire.
const FINGERS = [
  { tip: 8, pip: 6 }, // index
  { tip: 12, pip: 10 }, // majeur
  { tip: 16, pip: 14 }, // annulaire
  { tip: 20, pip: 18 }, // auriculaire
] as const

/**
 * Compte les doigts levés à partir des 21 points de repère.
 * Heuristique simple et robuste à l'orientation : un doigt est levé si
 * son extrémité est nettement plus éloignée du poignet que son articulation.
 */
export function countFingers(landmarks: Landmark[]): number {
  if (landmarks.length < 21) return 0

  const wrist = landmarks[0]
  let count = 0

  for (const f of FINGERS) {
    const tip = landmarks[f.tip]
    const pip = landmarks[f.pip]
    if (distance(tip, wrist) > distance(pip, wrist) * 1.15) {
      count++
    }
  }

  // Pouce : levé si le bout (4) est loin de l'index MCP (5) par rapport au MCP du pouce (2).
  const thumbTip = landmarks[4]
  const thumbMcp = landmarks[2]
  const indexMcp = landmarks[5]
  if (distance(thumbTip, indexMcp) > distance(thumbMcp, indexMcp) * 1.2) {
    count++
  }

  return count
}
