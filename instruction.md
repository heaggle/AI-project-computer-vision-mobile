# Adapter le PWA à la reconnaissance de plantes (ou autre chose)

Ce document explique comment transformer le démonstrateur « compteur de doigts »
en une application de **classification d'images** (ex. reconnaître des espèces de
plants, des maladies, des stades de croissance…). Tout le socle (PWA, caméra,
offline, installable) **reste inchangé** : seuls le modèle et ~2 fichiers de code
changent.

---

## 1. Principe : ce qui change, ce qui ne change pas

| | Compteur de doigts (actuel) | Reconnaissance de plants (cible) |
|---|---|---|
| Tâche IA | **Détection de points de repère** (`HandLandmarker`) | **Classification d'image** (`ImageClassifier`) |
| Sortie | 21 points (x, y, z) par main | Une liste de `{ label, score }` |
| Modèle | `hand_landmarker.task` | `mon_modele.tflite` / `.task` |
| Code IA | `src/lib/handDetector.ts` | **nouveau** `src/lib/classifier.ts` |
| Logique métier | `src/lib/countFingers.ts` | affichage direct des résultats |
| Caméra + offline + PWA | **inchangés** | **inchangés** |

> À retenir : MediaPipe propose deux familles de tâches.
> - **Landmarker** (main, visage, pose) → prédit des *points*.
> - **Classifier** (image, texte, audio) → prédit une *catégorie* parmi N.
>
> Pour des plants, on veut une *catégorie* → **`ImageClassifier`**.

---

## 2. Étape 1 — Obtenir un modèle de classification de plantes

### Option A (recommandée) : entraîner un modèle custom avec MediaPipe Model Maker

C'est la voie la plus simple pour des classes personnalisées (espèces, maladies).
Le plus pratique : un **notebook Google Colab** (GPU gratuit).

**Préparation des données** — organiser les photos dans des sous-dossiers, un
dossier par classe :

```
plantes/
├── manioc_sain/      # ~50-200 photos .jpg
├── manioc_malade/
├── tomate_sain/
├── tomate_malade/
└── ...
```

Plus il y a de photos variées (angles, lumières, fonds) par classe, mieux c'est.
Viser au moins ~50 images/classe pour un premier test.

**Entraînement** (dans Colab) :

```python
!pip install -q mediapipe-model-maker

from mediapipe_model_maker import image_classifier

# 1. Charger le jeu de données (un dossier = une classe)
data = image_classifier.Dataset.from_folder('plantes')

# 2. Découper entraînement / validation / test
train_data, rest = data.split(0.8)
validation_data, test_data = rest.split(0.5)

# 3. Choisir un modèle de base (MobileNetV2 = bon compromis taille/précision)
spec = image_classifier.SupportedModels.MOBILENET_V2
hparams = image_classifier.HParams(export_dir='exported_model')
options = image_classifier.ImageClassifierOptions(supported_model=spec, hparams=hparams)

# 4. Entraîner
model = image_classifier.ImageClassifier.create(
    train_data=train_data,
    validation_data=validation_data,
    options=options,
)

# 5. Évaluer
loss, accuracy = model.evaluate(test_data)
print('Test accuracy:', accuracy)

# 6. Exporter
model.export_model()  # → exported_model/model.tflite (+ labels.txt)
```

Le fichier **`model.tflite`** contient les labels (noms de classes) **intégrés dans
ses métadonnées** : MediaPipe les lit automatiquement. On le renomme puis on le
dépose dans `public/models/` (voir Étape 3).

### Option B : utiliser un modèle pré-entraîné (pour tester sans entraîner)

Les modèles officiels MediaPipe (EfficientNet-Lite, MobileNet…) sont des
`.tflite` téléchargeables sur la page
[ImageClassifier de MediaPipe](https://ai.google.dev/edge/mediapipe/solutions/vision/image_classifier).
Ils reconnaissent ~1000 classes ImageNet (pas des plantes spécifiques), mais
permettent de **valider le pipeline** sans entraîner quoi que ce soit.

```bash
# Exemple : EfficientNet-Lite0 (float32), ~18 Mo
curl -L -o public/models/classifier.tflite \
  https://storage.googleapis.com/mediapipe-tasks/image_classifier/efficientnet_lite0_fp32.tflite
```

> Astuce : si un `.tflite` n'a pas de labels intégrés, `category.categoryName`
> sera vide ; on peut alors mapper `category.index` vers un tableau de labels
> défini dans le code (voir Annexe).

### Option C : alternative TensorFlow.js

Si un jour tu préfères `@tensorflow/tfjs` + `@tensorflow-models/mobilenet` ou un
modèle TF.js converti, c'est possible, mais on **resterait** sur MediaPipe Tasks
pour ne pas changer de stack. Ce document couvre donc MediaPipe.

---

## 3. Étape 2 — Adapter le code

### 3.1 Nouveau module `src/lib/classifier.ts` (remplace `handDetector.ts`)

```ts
import {
  FilesetResolver,
  ImageClassifier,
  type ImageClassifierResult,
} from '@mediapipe/tasks-vision'

let classifier: ImageClassifier | null = null

/**
 * Charge le modèle de classification (`.tflite` ou `.task`).
 * Le runtime WASM est déjà servi localement dans public/wasm (pré-caché).
 */
export async function loadClassifier(
  modelFile = '/models/model.tflite',
): Promise<ImageClassifier> {
  if (classifier) return classifier

  // Pas de slash final : `forVisionTasks` ajoute déjà un `/` (sinon `/wasm//…`).
  const wasmBase = new URL('/wasm', window.location.origin).toString()
  const modelUrl = new URL(modelFile, window.location.origin).toString()
  const vision = await FilesetResolver.forVisionTasks(wasmBase)

  const create = (delegate: 'GPU' | 'CPU') =>
    ImageClassifier.createFromOptions(vision, {
      baseOptions: { modelAssetPath: modelUrl, delegate },
      runningMode: 'IMAGE', // photo unique (recommandé pour les plants)
      maxResults: 3,        // top 3 prédictions
      scoreThreshold: 0.5,  // ignorer les scores < 50 %
    })

  // GPU si possible, sinon repli sur CPU.
  try {
    classifier = await create('GPU')
  } catch {
    classifier = await create('CPU')
  }
  return classifier
}

/**
 * Classe une image (frame vidéo ou canvas).
 * Retourne { classifications: [{ categories: [{ categoryName, score }] }] }.
 */
export function classifyImage(
  source: HTMLVideoElement | HTMLCanvasElement,
): ImageClassifierResult | null {
  if (!classifier) return null
  return classifier.classify(source) // mode IMAGE
}
```

### 3.2 Adapter `src/App.tsx`

Deux stratégies possibles :

- **Mode photo (recommandé pour les plants)** : on n'analyse qu'à la demande
  (bouton « Analyser »). Économe en batterie, plus adapté au terrain.
- **Mode flux continu** : classification à chaque frame (comme l'actuel compteur
  de doigts), plus réactif mais plus consommateur.

**Exemple — mode photo.** On capture la frame vidéo dans un canvas hors-écran,
puis on la classe :

```tsx
import { useEffect, useRef, useState } from 'react'
import { useCamera } from './hooks/useCamera'
import { loadClassifier, classifyImage } from './lib/classifier'
import './App.css'

interface Prediction {
  label: string
  score: number
}

export default function App() {
  const { videoRef, start, status: camStatus, error: camError } = useCamera()
  const [modelState, setModelState] = useState<'loading' | 'ready' | 'error'>('loading')
  const [predictions, setPredictions] = useState<Prediction[]>([])
  const captureRef = useRef<HTMLCanvasElement>(null)

  // Charge le modèle une fois au démarrage.
  useEffect(() => {
    loadClassifier()
      .then(() => setModelState('ready'))
      .catch((e) => setModelState('error'))
  }, [])

  const analyze = () => {
    const video = videoRef.current
    const canvas = captureRef.current
    if (!video || !canvas) return

    // Capture la frame courante dans un canvas.
    canvas.width = video.videoWidth
    canvas.height = video.videoHeight
    canvas.getContext('2d')?.drawImage(video, 0, 0, canvas.width, canvas.height)

    const result = classifyImage(canvas)
    if (!result) return

    // Aplatit les catégories de la première (et seule) tête de classification.
    const categories = result.classifications[0]?.categories ?? []
    setPredictions(
      categories.map((c) => ({
        label: c.categoryName || c.displayName || `classe ${c.index}`,
        score: c.score,
      })),
    )
  }

  return (
    <div className="app">
      <div className="stage">
        <video ref={videoRef} className="video" playsInline muted autoPlay />
        <canvas ref={captureRef} style={{ display: 'none' }} />

        {camStatus !== 'active' && (
          <div className="controls">
            <button className="btn" onClick={start}>📷 Activer la caméra</button>
            {camError && <p className="error">{camError}</p>}
          </div>
        )}

        {camStatus === 'active' && (
          <div className="controls">
            <button className="btn" onClick={analyze} disabled={modelState !== 'ready'}>
              🔍 Analyser
            </button>
          </div>
        )}

        <div className="results">
          {predictions.map((p, i) => (
            <div key={i} className="result">
              <span>{p.label}</span>
              <span>{Math.round(p.score * 100)} %</span>
            </div>
          ))}
        </div>
      </div>
    </div>
  )
}
```

> Il faut ajouter les classes CSS `.results` / `.result` dans `App.css`.

**Variante — mode flux continu** : changer `runningMode: 'VIDEO'` et utiliser
`classifier.classifyForVideo(video, performance.now())` dans la boucle
`requestAnimationFrame`, exactement comme le fait `handDetector.ts` actuellement.
Le résultat se lit de la même façon (`result.classifications[0].categories`).

### 3.3 Supprimer / neutraliser l'ancien code

- Supprimer `src/lib/countFingers.ts` (plus utile).
- Supprimer `src/lib/handDetector.ts` (remplacé par `classifier.ts`).
- Dans `App.tsx` : retirer le dessin des points (`drawHand`, `CONNECTIONS`) et
  le compteur de doigts.

---

## 4. Étape 3 — Déposer le modèle et vérifier le pré-cache

1. Placer le modèle dans `public/models/` :

   ```bash
   # ex. modèle custom exporté par Model Maker
   cp exported_model/model.tflite public/models/model.tflite
   ```

2. Vérifier le chemin passé à `loadClassifier()` (`'/models/model.tflite'`).

3. Le Service Worker est **déjà configuré** pour pré-cacher les modèles :

   ```ts
   // vite.config.ts (déjà en place)
   workbox: {
     globPatterns: ['**/*.{js,css,html,wasm,png,svg,ico,task,json}'],
     maximumFileSizeToCacheInBytes: 20 * 1024 * 1024, // 20 Mo
   }
   ```

   - **Attention à la taille** : si le modèle dépasse **20 Mo**, augmenter
     `maximumFileSizeToCacheInBytes` (et prévoir que le 1er chargement pèsera
     d'autant). Si on veut aussi pré-cacher les `.tflite`, ajouter `tflite` au
     `globPatterns`.

   ```ts
   globPatterns: ['**/*.{js,css,html,wasm,png,svg,ico,task,tflite,json}'],
   ```

4. Reconstruire :

   ```bash
   npm run build
   ```

---

## 5. Conseils pratiques pour le terrain

- **Taille du modèle** : MobileNetV2 (~9 Mo) ou EfficientNet-Lite0 (~18 Mo en
  float32, ~4-5 Mo en int8) sont de bons compromis mobile. En campagne avec une
  connexion limitée, viser le modèle **int8/quantisé** le plus petit acceptable.
- **Seuil de confiance** : `scoreThreshold` (ex. 0.5-0.7) évite d'afficher des
  résultats hasardeux. Afficher « Incertain » en dessous.
- **Batterie** : privilégier le **mode photo** (analyse à la demande) plutôt que
  le flux continu. Couper le flux caméra après analyse si besoin (`stop()` du
  hook `useCamera`).
- **Labels en français** : Model Maker nomme les classes d'après les noms de
  dossiers. Utiliser des noms de dossiers déjà lisibles (ex. `tomate_malade`), ou
  mapper `category.categoryName` vers un libellé français dans le code.
- **GPU vs CPU** : le délégué GPU est plus rapide mais échoue parfois sur
  certains téléphones ; le repli CPU du `loadClassifier()` ci-dessus couvre ce cas.
- **Plusieurs classes très proches** : si la précision est faible, augmenter le
  nombre d'images, varier fonds/lumières, et éventuellement passer à
  EfficientNet-Lite2/4 (plus gros mais plus précis).

---

## 6. Annexe — mapping manuel des labels (si le modèle n'en a pas)

Si le `.tflite` n'embarque pas de labels, `categoryName` est vide. On mappe alors
l'index vers un tableau défini à la main (ordre identique à celui des classes à
l'entraînement) :

```ts
const LABELS = ['manioc_sain', 'manioc_malade', 'tomate_sain', 'tomate_malade']

const predictions = categories.map((c) => ({
  label: LABELS[c.index] ?? `classe ${c.index}`,
  score: c.score,
}))
```

---

## Récapitulatif des fichiers touchés

| Fichier | Action |
|---|---|
| `src/lib/classifier.ts` | **nouveau** — remplace `handDetector.ts` |
| `src/App.tsx` | remplacer comptage/points par la classification |
| `src/lib/countFingers.ts` | supprimer |
| `src/lib/handDetector.ts` | supprimer |
| `public/models/` | y déposer le nouveau modèle (`.tflite` / `.task`) |
| `vite.config.ts` | (optionnel) ajouter `tflite` au pré-cache, ajuster la taille max |
