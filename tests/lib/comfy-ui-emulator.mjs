/**
 * Локальный сервер-эмулятор ComfyUI.
 *
 * Emulator повторяет протокол настоящего ComfyUI в объёме, нужном студии:
 * `POST /prompt`, `GET /history/{prompt_id}`, `GET /view`, `POST /free`,
 * `POST /interrupt`, `GET /system_stats`. Он нужен, чтобы проверять протокол,
 * публикацию и каталог без установленного ComfyUI и без GPU.
 *
 * Это не «имитация работы генератора»: эмулятор отдаёт заранее заданный
 * PNG-файл и честно сообщает об ошибках узлов. Настоящий прогон на модели
 * пользователя остаётся ручной проверкой владельца.
 */
import { createServer } from 'node:http';
import { createPng } from './png.mjs';

/**
 * Поднимает сервер-эмулятор ComfyUI на свободном loopback-порту.
 *
 * Порт выбирается ядром: тест не занимает фиксированный адрес и не конфликтует
 * с другими процессами.
 *
 * @param {{width?: number, height?: number, nodeErrors?: object|null,
 *   failPrompt?: boolean, emptyHistoryResponses?: number,
 *   brokenImage?: boolean, wrongSize?: boolean}} options опции эмулятора
 * @returns {Promise<object>} описание сервера-эмулятора
 */
export async function startComfyUiEmulator(options = {}) {
  const width = options.width ?? 1024;
  const height = options.height ?? 1024;
  const emptyHistoryResponses = options.emptyHistoryResponses ?? 1;

  const state = {
    promptCount: 0,
    freeCount: 0,
    interruptCount: 0,
    lastWorkflow: null,
    historyPolls: 0,
  };

  const server = createServer((request, response) => {
    const url = new URL(request.url ?? '/', 'http://127.0.0.1');

    if (request.method === 'GET' && url.pathname === '/system_stats') {
      response.writeHead(200, { 'content-type': 'application/json' });
      response.end(JSON.stringify({ system: { comfyui_version: '0.47.0' } }));
      return;
    }

    if (request.method === 'POST' && url.pathname === '/prompt') {
      state.promptCount += 1;
      void handlePrompt(request, response, state, options);
      return;
    }

    if (request.method === 'GET' && url.pathname.startsWith('/history/')) {
      state.historyPolls += 1;
      if (state.historyPolls <= emptyHistoryResponses) {
        response.writeHead(200, { 'content-type': 'application/json' });
        response.end(JSON.stringify({}));
        return;
      }
      response.writeHead(200, { 'content-type': 'application/json' });
      response.end(
        JSON.stringify({
          'prompt-1': {
            outputs: {
              '7': {
                images: [{ filename: 'generated.png', subfolder: '', type: 'output' }],
              },
            },
          },
        }),
      );
      return;
    }

    if (request.method === 'GET' && url.pathname === '/view') {
      if (options.brokenImage === true) {
        response.writeHead(200, { 'content-type': 'image/png' });
        response.end(Buffer.from('не PNG', 'utf8'));
        return;
      }
      const pngWidth = options.wrongSize === true ? Math.floor(width / 2) : width;
      const pngHeight = options.wrongSize === true ? Math.floor(height / 2) : height;
      response.writeHead(200, { 'content-type': 'image/png' });
      response.end(createPng(pngWidth, pngHeight));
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
    throw new Error('не удалось получить адрес сервера-эмулятора ComfyUI');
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
    get lastWorkflow() {
      return state.lastWorkflow;
    },
    get freeCount() {
      return state.freeCount;
    },
    get interruptCount() {
      return state.interruptCount;
    },
  };
}

/** Обрабатывает постановку промпта. */
async function handlePrompt(request, response, state, options) {
  const body = await readBody(request);
  let parsed = {};
  try {
    parsed = JSON.parse(body);
  } catch {
    parsed = {};
  }
  state.lastWorkflow = parsed.prompt ?? null;

  if (options.failPrompt === true) {
    response.writeHead(500, { 'content-type': 'application/json' });
    response.end(JSON.stringify({ error: { message: 'workflow rejected' } }));
    return;
  }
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

/** Читает тело запроса целиком. */
async function readBody(request) {
  const chunks = [];
  for await (const chunk of request) {
    chunks.push(chunk);
  }
  return Buffer.concat(chunks).toString('utf8');
}
