# Plant Vision (PWA hors ligne)

Démo de vision par ordinateur sur mobile : une PWA installable **sans APK**, qui
fonctionne **hors ligne** et utilise la **caméra** du téléphone. Pour l'instant,
elle **compte les doigts** d'une main (détection des 21 points de repère via
MediaPipe HandLandmarker, exécuté localement en WebAssembly).

L'objectif à terme : adapter ce socle à l'analyse de plants en campagne
(reconnaissance d'espèces / maladies avec un classificateur d'images type
MobileNet ou EfficientNet fine-tuné).

## Stack

- **Vite + React + TypeScript**
- **vite-plugin-pwa** (Workbox) pour l'installation + le mode hors ligne
- **@mediapipe/tasks-vision** (`HandLandmarker`) pour la détection de main
- Modèle `hand_landmarker.task` (~7,8 Mo) et runtime WASM servis en local et
  pré-cachés par le Service Worker.

## Lancer en développement

```bash
npm install
npm run dev
```

Puis ouvrir l'URL affichée (http://localhost:5173). La caméra fonctionne en
`localhost` (contexte sécurisé).

## Tester sur son téléphone Android

La caméra (`getUserMedia`) exige un **contexte sécurisé (HTTPS)**. En local, le
plus simple est un tunnel HTTPS :

```bash
npm run build
npx vite preview --host
```

puis, dans un autre terminal, exposer le port (ex. 4173) via Cloudflare :

```bash
npx cloudflared tunnel --url http://localhost:4173
```

Ouvrir l'URL `https://….trycloudflare.com` sur le téléphone, autoriser la caméra,
puis **« Ajouter à l'écran d'accueil »** (menu Chrome) pour l'installer comme une
vraie app. Une fois chargée une première fois, elle fonctionne sans réseau.

## Build de production

```bash
npm run build
# le résultat est dans dist/ (à servir en HTTPS, ex. Netlify / Vercel / GitHub Pages)
```

## Structure

```
src/
  App.tsx              → UI, boucle de détection, dessin des points
  hooks/useCamera.ts   → accès caméra (getUserMedia)
  lib/handDetector.ts  → chargement du modèle + détection
  lib/countFingers.ts  → heuristique de comptage des doigts
public/
  models/hand_landmarker.task  → modèle (pré-caché)
  wasm/                       → runtime WebAssembly de MediaPipe (pré-caché)
  icons/                      → icônes PWA
scripts/generate-icons.mjs    → génère les icônes PNG (sans dépendance)
```

## Prochaines étapes (vers l'analyse de plants)

1. Remplacer `HandLandmarker` par `ImageClassifier` (`@mediapipe/tasks-vision`)
   avec un modèle `.tflite` (MobileNet/EfficientNet) fine-tuné sur un jeu de
   photos de plants.
2. Ajouter la capture photo (canvas) + envoi au classificateur au lieu d'un flux
   vidéo continu (plus économe en batterie).
3. Prévoir un cache du modèle et un écran de résultats hors ligne.

## Notes

- Premier chargement : ~30 Mo téléchargés (modèle + WASM), puis 100 % offline.
- Le comptage du pouce repose sur une heuristique simple : il peut être ajusté
  dans `countFingers.ts` selon les conditions réelles.
