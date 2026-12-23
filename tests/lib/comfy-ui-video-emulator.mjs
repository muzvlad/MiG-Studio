/**
 * Локальный сервер-эмулятор ComfyUI для видеопротокола Wan (SPEC-012).
 *
 * Эмулятор повторяет подмножество настоящего ComfyUI, нужное worker'у видео:
 * `POST /upload/image`, `POST /prompt`, `GET /history/{prompt_id}`,
 * `GET /view`, `POST /free`, `POST /interrupt`.
 *
 * Это проверка протокола, а не заявление о работе Wan на GPU: эмулятор отдаёт
 * заранее подготовленный MP4 и честно сообщает об ошибках узлов. Настоящий
 * прогон на модели пользователя остаётся приёмкой этапа E.
 */
import { spawnSync } from 'node:child_process';
import { createServer } from 'node:http';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const repoRoot = fileURLToPath(new URL('../..', import.meta.url));
const mediaCoreEntry = join(repoRoot, 'packages', 'media-core', 'dist', 'index.js');

/**
 * Поднимает сервер-эмулятор ComfyUI с видеопротоколом.
 *
 * @param {{videoBytes?: Buffer, width?: number, height?: number,
 *   durationSeconds?: number, nodeErrors?: object|null,
 *   executionError?: object|null, withoutVideo?: boolean,
 *   uploadName?: string, historyFileName?: string}} options опции эмулятора
 * @returns {Promise<object>} описание сервера-эмулятора
 */
export async function startComfyUiVideoEmulator(options = {}) {
  const state = {
    promptCount: 0,
    freeCount: 0,
    interruptCount: 0,
    uploadCount: 0,
    lastWorkflow: null,
    lastUploadFileName: null,
    lastInterruptPromptId: null,
    historyPolls: 0,
  };

  const videoBytes =
    options.videoBytes ??
    (await createSampleVideo({
      width: options.width ?? 1280,
      height: options.height ?? 704,
      durationSeconds: options.durationSeconds ?? 1,
    }));

  const server = createServer((request, response) => {
    const url = new URL(request.url ?? '/', 'http://127.0.0.1');

    if (request.method === 'POST' && url.pathname === '/upload/image') {
      state.uploadCount += 1;
      void handleUpload(request, response, state, options);
      return;
    }

    if (request.method === 'POST' && url.pathname === '/prompt') {
      state.promptCount += 1;
      void handlePrompt(request, response, state, options);
      return;
    }

    if (request.method === 'GET' && url.pathname.startsWith('/history/')) {
      state.historyPolls += 1;
      const promptId = decodeURIComponent(url.pathname.slice('/history/'.length));
      response.writeHead(200, { 'content-type': 'application/json' });
      response.end(JSON.stringify({ [promptId]: buildHistoryEntry(options) }));
      return;
    }

    if (request.method === 'GET' && url.pathname === '/view') {
      response.writeHead(200, { 'content-type': 'video/mp4' });
      response.end(videoBytes);
      return;
    }

    if (request.method === 'POST' && url.pathname === '/free') {
      state.freeCount += 1;
      response.writeHead(200, { 'content-type': 'application/json' });
      response.end(JSON.stringify({}));
      return;
    }

    if (request.method === 'POST' && url.pathname === '/interrupt') {
      state.interruptCount += 1;
      void rememberInterrupt(request, state);
      response.writeHead(200, { 'content-type': 'application/json' });
      response.end(JSON.stringify({}));
      return;
    }

    response.writeHead(404, { 'content-type': 'application/json' });
    response.end(JSON.stringify({ error: 'not found' }));
  });

  await new Promise((resolvePromise) => {
    server.listen(0, '127.0.0.1', resolvePromise);
  });

  const address = server.address();
  if (address === null || typeof address === 'string') {
    throw new Error('не удалось получить адрес видео-эмулятора ComfyUI');
  }

  return {
    endpoint: `http://127.0.0.1:${address.port}`,
    async close() {
      await new Promise((resolvePromise) => {
        server.close(() => resolvePromise());
      });
    },
    get promptCount() {
      return state.promptCount;
    },
    get uploadCount() {
      return state.uploadCount;
    },
    get lastWorkflow() {
      return state.lastWorkflow;
    },
    get lastUploadFileName() {
      return state.lastUploadFileName;
    },
    get freeCount() {
      return state.freeCount;
    },
    get interruptCount() {
      return state.interruptCount;
    },
    get lastInterruptPromptId() {
      return state.lastInterruptPromptId;
    },
    get historyPolls() {
      return state.historyPolls;
    },
  };
}

/**
 * Строит запись истории задачи ComfyUI.
 *
 * Формат повторяет настоящий сервер: `outputs` с файлами результата и
 * `status` со статусом выполнения и журналом сообщений.
 */
function buildHistoryEntry(options) {
  if (options.executionError !== undefined && options.executionError !== null) {
    return {
      outputs: {},
      status: {
        status_str: 'error',
        completed: false,
        messages: [
          ['execution_start', { prompt_id: 'prompt-1' }],
          ['execution_error', options.executionError],
        ],
      },
    };
  }

  if (options.withoutVideo === true) {
    return {
      outputs: {},
      status: {
        status_str: 'success',
        completed: true,
        messages: [['execution_start', { prompt_id: 'prompt-1' }]],
      },
    };
  }

  return {
    outputs: {
      '58': {
        images: [
          {
            filename: options.historyFileName ?? 'wan-video.mp4',
            subfolder: '',
            type: 'output',
          },
        ],
      },
    },
  };
}

/** Запоминает имя файла ключевого кадра из multipart-тела. */
async function handleUpload(request, response, state, options) {
  const chunks = [];
  for await (const chunk of request) {
    chunks.push(chunk);
  }
  const body = Buffer.concat(chunks).toString('utf8');
  const match = /filename="([^"]+)"/u.exec(body);
  state.lastUploadFileName = match?.[1] ?? null;

  response.writeHead(200, { 'content-type': 'application/json' });
  response.end(
    JSON.stringify({
      name: options.uploadName ?? 'keyframe.png',
      subfolder: '',
      type: 'input',
    }),
  );
}

/** Обрабатывает постановку промпта. */
async function handlePrompt(request, response, state, options) {
  const chunks = [];
  for await (const chunk of request) {
    chunks.push(chunk);
  }
  let parsed = {};
  try {
    parsed = JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    parsed = {};
  }
  state.lastWorkflow = parsed.prompt ?? null;

  if (options.nodeErrors !== undefined && options.nodeErrors !== null) {
    response.writeHead(400, { 'content-type': 'application/json' });
    response.end(
      JSON.stringify({
        prompt_id: 'prompt-rejected',
        node_errors: options.nodeErrors,
      }),
    );
    return;
  }

  response.writeHead(200, { 'content-type': 'application/json' });
  response.end(JSON.stringify({ prompt_id: 'prompt-1', node_errors: {} }));
}

/** Запоминает идентификатор прерываемого промпта. */
async function rememberInterrupt(request, state) {
  const chunks = [];
  for await (const chunk of request) {
    chunks.push(chunk);
  }
  try {
    const parsed = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    state.lastInterruptPromptId = parsed.prompt_id ?? null;
  } catch {
    state.lastInterruptPromptId = null;
  }
}

/**
 * Собирает настоящий MP4 заданного размера и длительности.
 *
 * Файл кодируется FFmpeg: worker проверяет результат по содержимому, поэтому
 * заглушка с расширением `.mp4` не годится.
 */
async function createSampleVideo({ width, height, durationSeconds }) {
  const mediaCore = await import(pathToFileURL(mediaCoreEntry).href);
  const ffmpeg = mediaCore.findFfmpeg();
  if (ffmpeg === null) {
    throw new Error('FFmpeg не найден: MP4 для теста собрать нечем');
  }

  const directory = mkdtempSync(join(tmpdir(), 'mig-video-emulator-'));
  const path = join(directory, 'sample.mp4');
  try {
    const result = spawnSync(
      ffmpeg.path,
      [
        '-y',
        '-hide_banner',
        '-loglevel',
        'error',
        '-f',
        'lavfi',
        '-i',
        `color=c=blue:s=${width}x${height}:r=24:d=${durationSeconds}`,
        '-c:v',
        'libx264',
        '-pix_fmt',
        'yuv420p',
        path,
      ],
      { encoding: 'utf8', windowsHide: true, shell: false, timeout: 120_000 },
    );
    if (result.status !== 0) {
      throw new Error(`FFmpeg не собрал MP4: ${String(result.stderr)}`);
    }
    return readFileSync(path);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
}
