import { writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';

/**
 * Ставит единственную контрольную генерацию видео через API MiG Studio.
 *
 * Запрос идёт в штатный маршрут этапа C: backend собирает снимок задачи,
 * Job Manager ставит её в очередь, media-worker исполняет её через ComfyUI.
 */

const base = 'http://127.0.0.1:3210';
const projectId = '6d9b0f1e-0000-4000-8000-000000000001';
const sceneId = 'b8eb2937-3f27-4b29-8fa0-aa4293bfd706';
const modelId = '8e2f9725-85d5-4a48-b6ab-93605232ea00';

const prompt =
  "A small stylized animated character standing in a cozy children's room, gently turning its head and raising one hand to wave. Stable character appearance, smooth natural motion, consistent lighting, fixed camera.";

const body = {
  modelId,
  sceneId,
  mode: 't2v',
  keyframeAssetId: null,
  prompt,
  negativePrompt: '',
  profile: 'custom',
  seed: null,
  width: 704,
  height: 384,
  fps: 24,
  durationSeconds: 3,
  steps: 10,
  cfg: 5,
};

const startedAt = new Date().toISOString();
console.log(`submit at ${startedAt}`);

const response = await fetch(`${base}/api/v1/projects/${projectId}/video/generations`, {
  method: 'POST',
  headers: {
    'Content-Type': 'application/json',
    'X-Mig-Request': '1',
  },
  body: JSON.stringify(body),
});

const text = await response.text();
console.log(`HTTP ${response.status}`);
console.log(text);

const payload = {
  submittedAt: startedAt,
  request: body,
  httpStatus: response.status,
  response: (() => {
    try {
      return JSON.parse(text);
    } catch {
      return text;
    }
  })(),
};

writeFileSync(
  'C:\\Users\\user\\AppData\\Local\\Temp\\opencode\\stage-e-submission.json',
  JSON.stringify(payload, null, 2),
  'utf8',
);

console.log(
  `request sha256=${createHash('sha256').update(JSON.stringify(body)).digest('hex')}`,
);
