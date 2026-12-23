import {
  copyFileSync,
  existsSync,
  readFileSync,
  readdirSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { execFileSync } from 'node:child_process';
import { DatabaseSync } from 'node:sqlite';

/**
 * Сбор результатов единственной контрольной генерации:
 * проверка файла, ffprobe, декодирование, анализ движения, копирование
 * артефактов в каталог приёмки этапа E.
 */

const jobId = process.argv[2];
const variantId = process.argv[3];
const studio = 'http://127.0.0.1:3210';
const comfy = 'http://127.0.0.1:8188';
const workspace = 'E:\\Projects\\MiG-Studio';
const artifacts = `${workspace}\\docs\\art\\wan\\acceptance\\stage-e`;
const ffprobe =
  'E:\\Projects\\MiG-Studio\\tools\\ffmpeg-dist\\ffmpeg-9.1-essentials_build\\bin\\ffprobe.exe';
const ffmpeg =
  'E:\\Projects\\MiG-Studio\\tools\\ffmpeg-dist\\ffmpeg-9.1-essentials_build\\bin\\ffmpeg.exe';

const jobResponse = await fetch(`${studio}/api/v1/jobs/${jobId}`, {
  headers: { 'X-Mig-Request': '1' },
});
const job = await jobResponse.json();

const variantResponse = await fetch(
  `${studio}/api/v1/projects/6d9b0f1e-0000-4000-8000-000000000001/video/variants`,
  { headers: { 'X-Mig-Request': '1' } },
);
const variants = await variantResponse.json();
const variant = (variants.items ?? variants).find((item) => item.id === variantId);

// Снимок задачи из базы: фактические параметры, с которыми пошла генерация.
const db = new DatabaseSync(
  `${workspace}\\storage\\database\\mig-studio.db`,
  { readOnly: true },
);
const jobRow = db.prepare('select * from jobs where id = ?').get(jobId);
const snapshot = jobRow ? JSON.parse(jobRow.input_json) : null;
const attemptRows = db
  .prepare('select * from job_attempts where job_id = ? order by started_at')
  .all(jobId);
const logRows = db
  .prepare('select * from job_logs where job_id = ? order by created_at')
  .all(jobId);
db.close();

// Поиск итогового файла: сначала результат задачи, затем каталог рендеров.
const outputFiles = job.output?.files ?? [];
const renderCandidates = [];
const rendersRoot = `${workspace}\\storage\\renders\\${jobId}`;
if (existsSync(rendersRoot)) {
  for (const entry of readdirSync(rendersRoot, { withFileTypes: true })) {
    if (entry.isFile()) {
      const full = `${rendersRoot}\\${entry.name}`;
      renderCandidates.push({ path: full, sizeBytes: statSync(full).size });
    }
  }
}

const sourcePath =
  renderCandidates.find((item) => item.path.endsWith('.mp4'))?.path ??
  null;

if (!sourcePath) {
  throw new Error(
    `итоговый MP4 не найден: job.output=${JSON.stringify(job.output)} renders=${JSON.stringify(renderCandidates)}`,
  );
}

const targetPath = `${artifacts}\\control-generation.mp4`;
copyFileSync(sourcePath, targetPath);

const probe = JSON.parse(
  execFileSync(
    ffprobe,
    [
      '-v',
      'quiet',
      '-print_format',
      'json',
      '-show_format',
      '-show_streams',
      targetPath,
    ],
    { encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 },
  ),
);

// Полное декодирование: ошибки декодера не допускаются.
let decodeErrors = '';
try {
  decodeErrors = execFileSync(
    ffmpeg,
    ['-v', 'error', '-i', targetPath, '-f', 'null', '-'],
    { encoding: 'utf8', maxBuffer: 16 * 1024 * 1024, stdio: ['ignore', 'pipe', 'pipe'] },
  );
} catch (error) {
  decodeErrors = `${error.stdout ?? ''}${error.stderr ?? ''}`;
}

// Анализ движения: все кадры в маленьком сером формате, разница между соседями.
const rawPath = `${artifacts}\\frames-gray.raw`;
execFileSync(
  ffmpeg,
  [
    '-v',
    'error',
    '-i',
    targetPath,
    '-vf',
    'scale=64:36,format=gray',
    '-f',
    'rawvideo',
    '-y',
    rawPath,
  ],
  { encoding: 'utf8' },
);
const raw = readFileSync(rawPath);
const frameBytes = 64 * 36;
const frameCount = Math.floor(raw.length / frameBytes);
const differences = [];
for (let index = 1; index < frameCount; index += 1) {
  let sum = 0;
  for (let offset = 0; offset < frameBytes; offset += 1) {
    sum += Math.abs(raw[index * frameBytes + offset] - raw[(index - 1) * frameBytes + offset]);
  }
  differences.push(Number((sum / frameBytes).toFixed(4)));
}
const avgDifference =
  differences.length === 0
    ? 0
    : Number(
        (differences.reduce((sum, value) => sum + value, 0) / differences.length).toFixed(4),
      );
const maxDifference = differences.length === 0 ? 0 : Math.max(...differences);
const minDifference = differences.length === 0 ? 0 : Math.min(...differences);
const movingPairs = differences.filter((value) => value > 0.5).length;

// Контрольные кадры для визуальной приёмки.
const stillsDir = `${artifacts}\\screenshots`;
const stills = [];
const stillCount = 3;
for (let index = 0; index < stillCount; index += 1) {
  const position = Math.floor((index * (frameCount - 1)) / (stillCount - 1));
  const file = `${stillsDir}\\frame-${String(index + 1).padStart(2, '0')}-n${position}.png`;
  execFileSync(
    ffmpeg,
    [
      '-v',
      'error',
      '-i',
      targetPath,
      '-vf',
      `select=eq(n\\,${position})`,
      '-fps_mode',
      'passthrough',
      '-frames:v',
      '1',
      '-y',
      file,
    ],
    { encoding: 'utf8' },
  );
  stills.push({ position, file, sizeBytes: statSync(file).size });
}

// Workflow, который реально выполнил ComfyUI: собственная история сервера.
let comfyHistory = null;
let promptId = null;
try {
  const history = await (await fetch(`${comfy}/history`, { headers: { 'X-Mig-Request': '1' } })).json();
  const entries = Object.entries(history);
  for (const [id, entry] of entries.reverse()) {
    const outputs = JSON.stringify(entry.outputs ?? {});
    if (outputs.includes('wan-video')) {
      promptId = id;
      comfyHistory = entry;
      break;
    }
  }
} catch (error) {
  comfyHistory = { error: error.message };
}

const metadata = {
  collectedAt: new Date().toISOString(),
  job: {
    id: job.id,
    type: job.type,
    status: job.status,
    progress: job.progress,
    attempts: job.attempts,
    createdAt: job.createdAt,
    startedAt: job.startedAt,
    finishedAt: job.finishedAt,
    output: job.output,
    error: job.error ?? null,
  },
  variant: variant ?? null,
  snapshot,
  jobAttempts: attemptRows,
  jobLogs: logRows.map((row) => ({
    level: row.level,
    message: row.message,
    createdAt: row.created_at,
  })),
  file: {
    sourcePath,
    artifactPath: targetPath,
    sizeBytes: statSync(targetPath).size,
  },
  ffprobe: probe,
  decode: {
    command: 'ffmpeg -v error -i control-generation.mp4 -f null -',
    stderr: decodeErrors.trim(),
    clean: decodeErrors.trim() === '',
  },
  motion: {
    method:
      'последовательные кадры уменьшены до 64x36 в градациях серого, средняя абсолютная разница между соседними кадрами',
    frameCount,
    averageDifference: avgDifference,
    maxDifference,
    minDifference,
    pairsWithDifferenceAbove0_5: movingPairs,
    perFrameDifference: differences,
  },
  stills,
  comfyPromptId: promptId,
};

writeFileSync(
  `${artifacts}\\generation-metadata.json`,
  JSON.stringify(metadata, null, 2),
  'utf8',
);

writeFileSync(
  `${artifacts}\\workflow-snapshot.json`,
  JSON.stringify(
    {
      studioSnapshot: snapshot,
      comfyPromptId: promptId,
      comfyHistory: comfyHistory,
      comfyWorkflowVersion: snapshot?.workflowVersion ?? null,
    },
    null,
    2,
  ),
  'utf8',
);

console.log(
  JSON.stringify(
    {
      jobStatus: job.status,
      progress: job.progress,
      attempts: job.attempts,
      file: metadata.file,
      streams: probe.streams.map((stream) => ({
        codec: stream.codec_name,
        type: stream.codec_type,
        width: stream.width,
        height: stream.height,
        fps: stream.r_frame_rate,
        duration: stream.duration,
        frames: stream.nb_frames,
        pixFmt: stream.pix_fmt,
      })),
      format: {
        duration: probe.format.duration,
        sizeBytes: probe.format.size,
        bitRate: probe.format.bit_rate,
      },
      decode: metadata.decode,
      motion: {
        frameCount,
        averageDifference: avgDifference,
        maxDifference,
        minDifference,
        movingPairs,
      },
      stills,
      comfyPromptId: promptId,
      jobLogs: metadata.jobLogs.slice(-12),
    },
    null,
    2,
  ),
);
