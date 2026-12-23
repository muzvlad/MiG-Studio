#!/usr/bin/env node
/**
 * Собирает мультфрагмент «Мирон и Гера» через действующий API MiG Studio.
 *
 * Скрипт не обходит доменные правила: он импортирует подготовленные материалы,
 * регистрирует голоса, утверждает производственные профили и клипы, создаёт
 * реплики, синтезирует локальный звук и ставит финальный рендер в очередь.
 * Повторный запуск использует уже импортированные материалы и создаёт новые
 * утверждённые версии профилей и клипов с прежними именами.
 */
import { createHash, randomUUID } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const apiBase = process.env.MIG_API_BASE ?? 'http://127.0.0.1:3210/api/v1';
const projectId = '6d9b0f1e-0000-4000-8000-000000000001';
const sceneId = 'b8eb2937-3f27-4b29-8fa0-aa4293bfd706';
const outputProfileId = 'cba58d5a-6362-412b-9327-f0f7d7b4afca';
const referenceAssetId = 'a9172b11-ab54-46f3-846d-8576a548a0a4';
const sourceReferenceSha256 = 'b0aca99f53864ae7d8046f5ec18984dd24fa0960fba2d0f4ef7eeaa9dc144a54';
const sceneDurationSeconds = 18;
const artRoot = join(repoRoot, 'docs', 'art', 'characters', 'miron-gera');
const manifestPath = join(artRoot, 'manifest.json');
const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));

/** Выполняет JSON-запрос к локальному API и проверяет ответ. */
async function request(path, options = {}) {
  const response = await fetch(`${apiBase}${path}`, {
    method: options.method ?? 'GET',
    headers: {
      'x-mig-request': '1',
      ...(options.body === undefined ? {} : { 'content-type': 'application/json' }),
      ...options.headers,
    },
    body: options.body === undefined ? undefined : JSON.stringify(options.body),
  });
  const text = await response.text();
  const data = text === '' ? null : JSON.parse(text);
  if (!response.ok) {
    throw new Error(`${options.method ?? 'GET'} ${path}: ${response.status} ${text}`);
  }
  return data;
}

/** SHA-256 локального файла. */
function sha256(path) {
  return createHash('sha256').update(readFileSync(path)).digest('hex');
}

/** Импортирует файл или возвращает уже существующий ассет с тем же хэшем. */
async function importAsset(relativePath, category, description, metadata) {
  const absolutePath = join(repoRoot, relativePath);
  const checksum = sha256(absolutePath);
  const assets = await request(`/projects/${projectId}/assets?limit=500`);
  const existing = assets.find((asset) => asset.checksumSha256 === checksum);
  let asset = existing;
  if (asset === undefined) {
    const form = new FormData();
    form.append('file', new Blob([readFileSync(absolutePath)]), basename(absolutePath));
    const query = new URLSearchParams({ category, description });
    const response = await fetch(
      `${apiBase}/projects/${projectId}/assets/import?${query.toString()}`,
      { method: 'POST', headers: { 'x-mig-request': '1' }, body: form },
    );
    const text = await response.text();
    if (!response.ok) {
      throw new Error(`Импорт ${relativePath}: ${response.status} ${text}`);
    }
    const payload = JSON.parse(text);
    asset = payload.items[0].asset;
  }

  return request(`/assets/${asset.id}`, {
    method: 'PATCH',
    body: {
      name: basename(absolutePath),
      category,
      description,
      status: 'approved',
      metadata: {
        ...metadata,
        sourceReferenceAssetId: Object.hasOwn(metadata, 'sourceReferenceAssetId')
          ? metadata.sourceReferenceAssetId
          : referenceAssetId,
        sourceReferenceSha256: Object.hasOwn(metadata, 'sourceReferenceSha256')
          ? metadata.sourceReferenceSha256
          : sourceReferenceSha256,
        canonical: false,
      },
    },
  });
}

/** Создаёт или обновляет зарегистрированную голосовую модель. */
async function ensureVoice(specification) {
  const voices = await request(
    `/voices?projectId=${projectId}&includeGlobal=true`,
  );
  const existing = voices.items.find(
    (voice) =>
      voice.name === specification.name.toLowerCase() &&
      voice.modelFileName === specification.modelFileName,
  );
  const body = {
    projectId,
    name: specification.name,
    provider: 'piper',
    language: specification.language,
    version: specification.version,
    modelFileName: specification.modelFileName,
    voicesRootLabel: specification.voicesRootLabel,
    modelCardAssetId: specification.modelCardAssetId,
    datasetLicense: specification.datasetLicense,
    baseModel: specification.baseModel,
    trainingChain: specification.trainingChain,
    commercialUseStatus: specification.commercialUseStatus,
    status: 'approved',
  };
  if (existing === undefined) {
    return request('/voices', { method: 'POST', body });
  }
  const { projectId: _projectId, provider: _provider, ...updateBody } = body;
  return request(`/voices/${existing.id}`, { method: 'PATCH', body: updateBody });
}

/** Ключевой кадр анимации. */
function keyframe(timeMs, values = {}, interpolation = 'linear') {
  return {
    timeMs,
    rotation: values.rotation ?? 0,
    offsetX: values.offsetX ?? 0,
    offsetY: values.offsetY ?? 0,
    scale: values.scale ?? 1,
    opacity: values.opacity ?? 1,
    interpolation,
  };
}

/** Ключевые кадры управляемой прозрачностью части. */
function opacityTrack(partId, values) {
  const normalized = values[0]?.[0] === 0
    ? values
    : [[0, 0], ...values];
  return {
    target: 'part',
    partId,
    keyframes: normalized.map(([timeMs, opacity]) =>
      keyframe(timeMs, { opacity }, 'step'),
    ),
  };
}

/** Возвращает дорожки поэтапного моргания (blink-stage-1..3 + blink) для персонажа. */
function blinkStageTracks(characterId) {
  const isMiron = characterId === 'miron';
  const events = isMiron ? [320, 1120] : [480, 1320];
  const step = isMiron ? 42 : 48;
  const hold = isMiron ? 54 : 64;
  const stages = ['blink-stage-1', 'blink-stage-2', 'blink-stage-3'];
  const tracks = [];

  for (const [index, stage] of stages.entries()) {
    const values = [[0, 0]];
    for (const start of events) {
      const closeStart = start + index * step;
      const closeEnd = closeStart + step;
      const closedStart = start + stages.length * step;
      const closedEnd = closedStart + hold;
      const openStart = closedEnd + (stages.length - 1 - index) * step;
      const openEnd = openStart + step;
      values.push(
        [closeStart, 1],
        [closeEnd, 0],
        [openStart, 1],
        [openEnd, 0],
      );
    }
    tracks.push(opacityTrack(stage, values));
  }

  const closedValues = [[0, 0]];
  for (const start of events) {
    const closedStart = start + stages.length * step;
    const closedEnd = closedStart + hold;
    closedValues.push([closedStart, 1], [closedEnd, 0]);
  }
  tracks.push(opacityTrack('blink', closedValues));

  return tracks;
}

/** Скрывает все оверлеи, которые не используются в клипе. */
function hiddenOverlayTracks(visibleIds = new Set()) {
  const allOverlays = ['blink-stage-1', 'blink-stage-2', 'blink-stage-3', 'blink', 'expression-happy', 'eyebrow-question', 'mouth-open'];
  return allOverlays
    .filter((id) => !visibleIds.has(id))
    .map((id) => opacityTrack(id, [[0, 0]]));
}

/** Документ клипа из дорожек. */
function clipDocument(durationMs, loop, tracks) {
  return { version: 1, durationMs, loop, tracks };
}

/** Загружает бинарное содержимое ассета. */
async function requestBinary(path) {
  const response = await fetch(`${apiBase}${path}`, {
    headers: { 'x-mig-request': '1' },
  });
  if (!response.ok) {
    throw new Error(`GET ${path}: ${response.status} ${await response.text()}`);
  }
  return Buffer.from(await response.arrayBuffer());
}

/**
 * Извлекает PCM16 WAV и находит интервал фактической речи.
 *
 * Piper сохраняет в WAV тишину до и после слова. Для синхронизации рта
 * нужны границы не контейнера, а сигнала: иначе рот открывается заранее или
 * остаётся открытым после последнего слога.
 */
function measureVoiceActivity(wav) {
  if (
    wav.length < 44 ||
    wav.toString('ascii', 0, 4) !== 'RIFF' ||
    wav.toString('ascii', 8, 12) !== 'WAVE'
  ) {
    throw new Error('Голосовой ассет не является корректным WAV-файлом.');
  }

  let format = null;
  let data = null;
  let offset = 12;
  while (offset + 8 <= wav.length) {
    const chunkId = wav.toString('ascii', offset, offset + 4);
    const chunkSize = wav.readUInt32LE(offset + 4);
    const chunkStart = offset + 8;
    const chunkEnd = Math.min(wav.length, chunkStart + chunkSize);
    if (chunkId === 'fmt ' && chunkEnd - chunkStart >= 16) {
      format = {
        audioFormat: wav.readUInt16LE(chunkStart),
        channels: wav.readUInt16LE(chunkStart + 2),
        sampleRate: wav.readUInt32LE(chunkStart + 4),
        bitsPerSample: wav.readUInt16LE(chunkStart + 14),
      };
    } else if (chunkId === 'data') {
      data = wav.subarray(chunkStart, chunkEnd);
    }
    offset = chunkStart + chunkSize + (chunkSize % 2);
  }

  if (
    format === null ||
    data === null ||
    format.audioFormat !== 1 ||
    format.bitsPerSample !== 16 ||
    format.channels < 1
  ) {
    throw new Error('Голосовой ассет должен быть PCM16 WAV.');
  }

  const frameCount = Math.floor(data.length / 2 / format.channels);
  const samples = new Float64Array(frameCount);
  for (let frame = 0; frame < frameCount; frame += 1) {
    let sum = 0;
    for (let channel = 0; channel < format.channels; channel += 1) {
      const index = (frame * format.channels + channel) * 2;
      sum += data.readInt16LE(index) / 32768;
    }
    samples[frame] = sum / format.channels;
  }

  const windowSize = Math.max(1, Math.round(format.sampleRate * 0.01));
  const windowCount = Math.floor(samples.length / windowSize);
  const threshold = 10 ** (-45 / 20);
  let firstActive = null;
  let lastActive = null;
  for (let window = 0; window < windowCount; window += 1) {
    let sumSquares = 0;
    const start = window * windowSize;
    for (let index = start; index < start + windowSize; index += 1) {
      sumSquares += samples[index] * samples[index];
    }
    if (Math.sqrt(sumSquares / windowSize) >= threshold) {
      firstActive ??= window;
      lastActive = window;
    }
  }

  const durationMs = (samples.length / format.sampleRate) * 1000;
  if (firstActive === null || lastActive === null) {
    throw new Error('В голосовом ассете не найдено сигнала речи.');
  }

  // Небольшой запас вокруг сигнала компенсирует тихие согласные и смягчает
  // лёгкое опережение закрытия рта относительно последнего слога.
  return {
    startMs: Math.max(0, firstActive * 10 - 40),
    endMs: Math.min(durationMs, (lastActive + 1) * 10 + 80),
  };
}

/** Создаёт дорожку открытого рта по измеренному интервалу речи. */
function mouthOpacityTrack(activity, durationMs) {
  const startMs = Math.min(Math.max(0, activity.startMs), durationMs);
  const endMs = Math.min(Math.max(startMs + 80, activity.endMs), durationMs);
  const values = [[0, 0], [Math.round(startMs), 1]];
  let open = false;
  for (let time = Math.round(startMs) + 120; time < endMs; time += 120) {
    open = !open;
    values.push([time, open ? 1 : 0]);
  }
  values.push([Math.round(endMs), 0]);
  return opacityTrack('mouth-open', values);
}

/**
 * Создаёт разговорный клип под конкретную реплику.
 *
 * Движение корпуса и головы масштабируется под длительность речи, а рот
 * управляется измеренными границами звука. Один такой клип можно повторно
 * использовать для любой сцены с тем же текстом и тем же голосом.
 */
function talkClipDocument(durationMs, activity, expressionId = null, characterId = 'miron') {
  const times = [0, 0.21, 0.42, 0.63, 0.84, 1].map((ratio) =>
    Math.min(durationMs, Math.round(durationMs * ratio)),
  );
  const bodyValues = [
    { rotation: 0 },
    { rotation: 0.55, offsetY: -0.001 },
    { rotation: 0 },
    { rotation: -0.45, offsetY: 0.001 },
    { rotation: 0.2 },
    { rotation: 0 },
  ];
  const headValues = [
    { rotation: -1.5 },
    { rotation: 2.2 },
    { rotation: -0.8 },
    { rotation: 2 },
    { rotation: -1 },
    { rotation: 0 },
  ];
  const armValues = [
    { rotation: 0 },
    { rotation: 1.2 },
    { rotation: -0.8 },
    { rotation: 1 },
    { rotation: -0.3 },
    { rotation: 0 },
  ];

  // Простое моргание в середине клипа, под длительность речи.
  const blinkStart = Math.min(Math.max(0, durationMs - 180), Math.round(durationMs * 0.55));
  const simpleBlinkTrack = opacityTrack('blink', [[0, 0], [blinkStart, 1], [blinkStart + 130, 0]]);

  const visibleOverlays = new Set(['blink-stage-1', 'blink-stage-2', 'blink-stage-3', 'blink', 'mouth-open']);
  if (expressionId) visibleOverlays.add(expressionId);
  const tracks = [
    {
      target: 'bone',
      role: 'body',
      keyframes: times.map((time, index) => keyframe(time, bodyValues[index])),
    },
    {
      target: 'bone',
      role: 'head',
      keyframes: times.map((time, index) => keyframe(time, headValues[index])),
    },
    {
      target: 'bone',
      role: 'arm_l_forearm',
      keyframes: times.map((time, index) => keyframe(time, armValues[index])),
    },
    mouthOpacityTrack(activity, durationMs),
    simpleBlinkTrack,
    ...hiddenOverlayTracks(visibleOverlays),
  ];
  return clipDocument(durationMs, false, tracks);
}

/** Создаёт и утверждает переиспользуемый клип. */
async function ensureClip(name, category, document) {
  const created = await request(`/projects/${projectId}/animation-clips`, {
    method: 'POST',
    body: { name, category, document },
  });
  await request(`/projects/${projectId}/animation-clips/${created.id}/submit`, {
    method: 'POST',
    body: {},
  });
  await request(`/projects/${projectId}/animation-clips/${created.id}/approve`, {
    method: 'POST',
    body: {},
  });
  return request(`/projects/${projectId}/animation-clips/${created.id}`);
}

/** Строит производственный профиль персонажа из manifest и карты ассетов. */
function buildProfileDocument(character, assetIds, voice) {
  const parts = [...character.parts, ...character.overlays].map((part) => ({
    id: part.id,
    name: part.name,
    assetId: assetIds.get(part.path),
    boneId: part.boneId,
    pivotX: part.pivotX,
    pivotY: part.pivotY,
    offsetX: part.offsetX,
    offsetY: part.offsetY,
    rotation: 0,
    scale: part.scale,
    zIndex: part.zIndex,
    // Прозрачность из манифеста: оверлеи мимики скрыты по умолчанию и
    // появляются только когда клип это указывает. Части тела остаются
    // непрозрачными.
    opacity: part.opacity ?? 1,
  }));
  return {
    version: 1,
    canvas: character.canvas,
    bones: character.bones.map((bone) => ({
      id: bone.id,
      name: bone.name,
      parentId: bone.parentId,
      offsetX: bone.offsetX,
      offsetY: bone.offsetY,
      rotation: bone.rotation,
    })),
    parts,
    poses: [
      {
        id: 'neutral',
        name: 'Нейтральная поза',
        transforms: character.bones.map((bone) => ({
          boneId: bone.id,
          rotation: bone.rotation,
          offsetX: bone.offsetX,
          offsetY: bone.offsetY,
          scale: 1,
        })),
      },
    ],
    boneRoles: character.boneRoles,
    voice,
  };
}

/** Создаёт, утверждает и привязывает новую версию профиля к сцене. */
async function replaceProfile(character, assetIds, voice) {
  const profile = await request(
    `/characters/${character.databaseId}/production-profile/versions`,
    { method: 'POST', body: { copyApproved: false } },
  );
  const version = profile.versions.find((item) => item.status === 'draft');
  if (version === undefined) {
    throw new Error(`Не создан черновик профиля ${character.displayName}.`);
  }
  await request(
    `/characters/${character.databaseId}/production-profile/versions/${version.id}`,
    {
      method: 'PUT',
      body: { document: buildProfileDocument(character, assetIds, voice) },
    },
  );
  await request(
    `/characters/${character.databaseId}/production-profile/versions/${version.id}/submit`,
    { method: 'POST', body: {} },
  );

  await request(`/scenes/${sceneId}/character-profiles/${character.databaseId}`, {
    method: 'DELETE',
  });
  await request(
    `/characters/${character.databaseId}/production-profile/versions/${version.id}/approve`,
    { method: 'POST', body: {} },
  );
  await request(`/scenes/${sceneId}/character-profiles/${character.databaseId}`, {
    method: 'PUT',
    body: { versionId: version.id },
  });
  return version.id;
}

/** Сегмент клипа в слое сцены. */
function segment(clipId, startMs, endMs, transitionMs = 0) {
  return {
    id: randomUUID(),
    clipId,
    startMs: Math.round(startMs),
    endMs: Math.round(endMs),
    speed: 1,
    transitionMs,
  };
}

/** Ждёт завершения задачи рендера. */
async function waitForJob(jobId) {
  for (let attempt = 0; attempt < 1800; attempt += 1) {
    const job = await request(`/jobs/${jobId}`);
    if (job.status === 'completed') {
      return job;
    }
    if (job.status === 'failed' || job.status === 'cancelled') {
      throw new Error(`Задача ${jobId} завершилась со статусом ${job.status}: ${JSON.stringify(job)}`);
    }
    await new Promise((resolvePromise) => setTimeout(resolvePromise, 2000));
  }
  throw new Error(`Задача ${jobId} не завершилась за отведённое время.`);
}

async function main() {
  const assetIds = new Map();
  const assetMetadataByCharacter = new Map();
  for (const character of manifest.characters) {
    assetMetadataByCharacter.set(character.characterId, new Map());
  }

  for (const character of manifest.characters) {
    const characterMetadata = assetMetadataByCharacter.get(character.characterId);
    for (const part of [...character.parts, ...character.overlays]) {
      const absolutePath = join(artRoot, part.path);
      const isExpression = part.id.startsWith('expression-') ||
        part.id.startsWith('eyebrow-') ||
        part.id === 'blink' ||
        part.id === 'mouth-open' ||
        part.id.startsWith('blink-stage-');
      const asset = await importAsset(
        join('docs', 'art', 'characters', 'miron-gera', part.path),
        isExpression ? 'character_expressions' : 'characters',
        `Производная часть ${character.displayName}: ${part.name}`,
        {
          derivedFromPath: part.path,
          characterKey: character.characterId,
          partId: part.id,
        },
      );
      assetIds.set(part.path, asset.id);
      characterMetadata.set(part.path, asset.id);
    }
    const poseAsset = await importAsset(
      join('docs', 'art', 'characters', 'miron-gera', character.poseSheet),
      'character_poses',
      `Лист поз ${character.displayName}`,
      {
        derivedFromPath: character.poseSheet,
        characterKey: character.characterId,
      },
    );
    characterMetadata.set(character.poseSheet, poseAsset.id);
  }

  const backgroundAsset = await importAsset(
    join('docs', 'art', 'characters', 'miron-gera', manifest.background.path),
    'backgrounds',
    'Мультяшная комната для фрагмента «Мирон и Гера»',
    {
      generatedAsset: true,
      derivedFromPath: manifest.background.path,
      canonical: false,
    },
  );

  const dmitriCard = await importAsset(
    join('docs', 'research', 'piper', 'ru_RU-dmitri-medium.md'),
    'other',
    'Model card ru_RU-dmitri-medium',
    {
      sourceReferenceAssetId: null,
      sourceReferenceSha256: null,
      model: 'ru_RU-dmitri-medium',
      canonical: false,
    },
  );
  const irinaCard = await importAsset(
    join('docs', 'research', 'piper', 'ru_RU-irina-medium.md'),
    'other',
    'Model card ru_RU-irina-medium',
    {
      sourceReferenceAssetId: null,
      sourceReferenceSha256: null,
      model: 'ru_RU-irina-medium',
      canonical: false,
    },
  );

  const mironVoice = await ensureVoice({
    name: 'ru_RU-dmitri-medium',
    language: 'ru_RU',
    version: '1.0.0',
    modelFileName: 'ru_RU-dmitri-medium.onnx',
    voicesRootLabel: 'ru_RU-dmitri-medium',
    modelCardAssetId: dmitriCard.id,
    datasetLicense: 'CC0',
    baseModel: 'OHF Voice US English hifi_tts_92',
    trainingChain: {
      dataset: 'https://github.com/OHF-Voice/voice-datasets',
      datasetLicense: 'CC0',
      baseModel: 'hifi_tts_92',
      baseModelLicense: 'MIT',
    },
    commercialUseStatus: 'approved',
  });
  const geraVoice = await ensureVoice({
    name: 'ru_RU-irina-medium',
    language: 'ru_RU',
    version: '1.0.0',
    modelFileName: 'ru_RU-irina-medium.onnx',
    voicesRootLabel: 'ru_RU-irina-medium',
    modelCardAssetId: irinaCard.id,
    datasetLicense: 'Unknown (RHVoice dataset license in official model card)',
    baseModel: 'OHF Voice US English hifi_tts_92',
    trainingChain: {
      dataset: 'https://github.com/RHVoice/RHVoice',
      datasetLicense: 'Unknown',
      baseModel: 'hifi_tts_92',
      baseModelLicense: 'MIT',
      redistribution: 'Требуется отдельная проверка прав на обучающие данные.',
    },
    commercialUseStatus: 'review_required',
  });

  const miron = {
    ...manifest.characters.find((character) => character.characterId === 'miron'),
    databaseId: '082a0649-4077-4d37-92be-e37ce10c0999',
  };
  const gera = {
    ...manifest.characters.find((character) => character.characterId === 'gera'),
    databaseId: '8c2edb6e-0693-4edf-ba02-3eb8e422b1c4',
  };
  const mironAssets = assetMetadataByCharacter.get('miron');
  const geraAssets = assetMetadataByCharacter.get('gera');
  const mironProfileVersionId = await replaceProfile(
    miron,
    mironAssets,
    { voiceModelId: mironVoice.id, speed: 1.08, pitch: 0, pauseMs: 120 },
  );
  const geraProfileVersionId = await replaceProfile(
    gera,
    geraAssets,
    { voiceModelId: geraVoice.id, speed: 1.04, pitch: 0, pauseMs: 120 },
  );

  const idle = clipDocument(2400, true, [
    {
      target: 'bone',
      role: 'body',
      keyframes: [
        keyframe(0),
        keyframe(600, { rotation: 0.35, offsetY: -0.001 }),
        keyframe(1200),
        keyframe(1800, { rotation: -0.35, offsetY: 0.001 }),
        keyframe(2400),
      ],
    },
    {
      target: 'bone',
      role: 'head',
      keyframes: [
        keyframe(0, { rotation: -1 }),
        keyframe(600, { rotation: 1.4, offsetY: -0.001 }),
        keyframe(1200, { rotation: 0 }),
        keyframe(1800, { rotation: -1.4, offsetY: 0.001 }),
        keyframe(2400, { rotation: -1 }),
      ],
    },
    ...blinkStageTracks('miron'),
    ...hiddenOverlayTracks(new Set(['blink-stage-1', 'blink-stage-2', 'blink-stage-3', 'blink'])),
  ]);

  const wave = clipDocument(1800, false, [
    {
      target: 'bone',
      role: 'body',
      keyframes: [
        keyframe(0),
        keyframe(450, { rotation: 1.1, offsetY: -0.001 }),
        keyframe(900, { rotation: -0.5 }),
        keyframe(1350, { rotation: 0.8 }),
        keyframe(1800),
      ],
    },
    {
      target: 'bone',
      role: 'head',
      keyframes: [
        keyframe(0, { rotation: -2 }),
        keyframe(450, { rotation: -4 }),
        keyframe(900, { rotation: -2 }),
        keyframe(1350, { rotation: -4 }),
        keyframe(1800, { rotation: -2 }),
      ],
    },
    {
      target: 'bone',
      role: 'arm_l',
      keyframes: [
        keyframe(0),
        keyframe(450, { rotation: -0.5 }),
        keyframe(900, { rotation: 0.25 }),
        keyframe(1350, { rotation: -0.4 }),
        keyframe(1800),
      ],
    },
    {
      target: 'bone',
      role: 'arm_l_forearm',
      keyframes: [
        keyframe(0),
        keyframe(450, { rotation: 1.5 }),
        keyframe(900, { rotation: 0.8 }),
        keyframe(1350, { rotation: 1.8 }),
        keyframe(1800),
      ],
    },
    ...blinkStageTracks('miron'),
    ...hiddenOverlayTracks(new Set(['blink-stage-1', 'blink-stage-2', 'blink-stage-3', 'blink', 'expression-happy'])),
  ]);

  const headTurn = clipDocument(1600, false, [
    {
      target: 'bone',
      role: 'head',
      keyframes: [
        keyframe(0),
        keyframe(400, { rotation: 7, offsetX: 0.008 }),
        keyframe(800, { rotation: 7, offsetX: 0.008 }),
        keyframe(1200, { rotation: -4, offsetX: -0.005 }),
        keyframe(1600),
      ],
    },
    ...blinkStageTracks('miron'),
    ...hiddenOverlayTracks(new Set(['blink-stage-1', 'blink-stage-2', 'blink-stage-3', 'blink', 'eyebrow-question'])),
  ]);

  const blink = clipDocument(2400, false, [
    {
      target: 'bone',
      role: 'body',
      keyframes: [
        keyframe(0),
        keyframe(600, { rotation: 0.3, offsetY: -0.001 }),
        keyframe(1200),
        keyframe(1800, { rotation: -0.3, offsetY: 0.001 }),
        keyframe(2400),
      ],
    },
    {
      target: 'bone',
      role: 'head',
      keyframes: [
        keyframe(0, { rotation: -0.8 }),
        keyframe(600, { rotation: 1.1 }),
        keyframe(1200),
        keyframe(1800, { rotation: -1.1 }),
        keyframe(2400, { rotation: -0.8 }),
      ],
    },
    ...blinkStageTracks('miron'),
    ...hiddenOverlayTracks(new Set(['blink-stage-1', 'blink-stage-2', 'blink-stage-3', 'blink'])),
  ]);

  const clips = {
    idle: await ensureClip('Мирон и Гера — дыхание', 'idle', idle),
    wave: await ensureClip('Мирон и Гера — приветствие', 'gesture', wave),
    headTurn: await ensureClip('Мирон и Гера — поворот головы', 'custom', headTurn),
    blink: await ensureClip('Мирон и Гера — моргание', 'custom', blink),
  };

  await request(`/scenes/${sceneId}`, {
    method: 'PATCH',
    body: {
      durationSeconds: sceneDurationSeconds,
      readinessStatus: 'ready_for_render',
    },
  });

  const lines = [
    {
      id: randomUUID(),
      characterId: miron.databaseId,
      text: 'Привет, Гера!',
      voiceModelId: mironVoice.id,
      audioAssetId: null,
      startMs: 1000,
      durationMs: null,
    },
    {
      id: randomUUID(),
      characterId: gera.databaseId,
      text: 'Привет, Мирон!',
      voiceModelId: geraVoice.id,
      audioAssetId: null,
      startMs: 2000,
      durationMs: null,
    },
    {
      id: randomUUID(),
      characterId: miron.databaseId,
      text: 'Как дела?',
      voiceModelId: mironVoice.id,
      audioAssetId: null,
      startMs: 3000,
      durationMs: null,
    },
    {
      id: randomUUID(),
      characterId: gera.databaseId,
      text: 'У меня всё хорошо!',
      voiceModelId: geraVoice.id,
      audioAssetId: null,
      startMs: 4000,
      durationMs: null,
    },
  ];

  const baseLayers = [
    {
      id: randomUUID(),
      kind: 'background',
      name: 'Комната',
      assetId: backgroundAsset.id,
      canonicalVersionId: null,
      characterId: null,
      positionX: 0.5,
      positionY: 0.5,
      scale: 1,
      zIndex: 0,
      animation: 'static',
      startMs: 0,
      endMs: null,
      clips: [],
    },
    {
      id: randomUUID(),
      kind: 'character',
      name: 'Мирон',
      assetId: null,
      canonicalVersionId: null,
      characterId: miron.databaseId,
      positionX: 0.36,
      positionY: (970 - (0.74 * 1080) / 2) / 1080,
      scale: 0.74,
      zIndex: 10,
      animation: 'static',
      startMs: 0,
      endMs: null,
      clips: [],
    },
    {
      id: randomUUID(),
      kind: 'character',
      name: 'Гера',
      assetId: null,
      canonicalVersionId: null,
      characterId: gera.databaseId,
      positionX: 0.66,
      positionY: (970 - (0.596774193548387 * 1080) / 2) / 1080,
      scale: 0.596774193548387,
      zIndex: 11,
      animation: 'static',
      startMs: 0,
      endMs: null,
      clips: [],
    },
  ];

  await request(`/scenes/${sceneId}/composition`, {
    method: 'PUT',
    body: { layers: baseLayers, dialogue: lines },
  });

  for (const line of lines) {
    const voice = await request(`/scenes/${sceneId}/dialogue/${line.id}/voice`, {
      method: 'POST',
      body: { voiceModelId: line.voiceModelId },
    });
    line.audioAssetId = voice.audioAssetId;
    line.durationMs = voice.durationMs;
    const wav = await requestBinary(`/assets/${line.audioAssetId}/content`);
    const activity = measureVoiceActivity(wav);
    line.speechStartMs = Math.round(activity.startMs);
    line.speechEndMs = Math.round(activity.endMs);
  }

  const mironGreetingStart = 3000;
  const mironGreetingEnd = mironGreetingStart + lines[0].durationMs;
  const geraGreetingStart = mironGreetingEnd + 700;
  const geraGreetingEnd = geraGreetingStart + lines[1].durationMs;
  const mironQuestionStart = geraGreetingEnd + 900;
  const mironQuestionEnd = mironQuestionStart + lines[2].durationMs;
  const geraAnswerStart = mironQuestionEnd + 700;
  const geraAnswerEnd = geraAnswerStart + lines[3].durationMs;

  lines[0].startMs = mironGreetingStart;
  lines[1].startMs = geraGreetingStart;
  lines[2].startMs = mironQuestionStart;
  lines[3].startMs = geraAnswerStart;

  clips.talkMironGreeting = await ensureClip(
    'Мирон и Гера — приветствие Мирона',
    'talk',
    talkClipDocument(lines[0].durationMs, {
      startMs: lines[0].speechStartMs,
      endMs: lines[0].speechEndMs,
    }, null, 'miron'),
  );
  clips.talkGeraGreeting = await ensureClip(
    'Мирон и Гера — приветствие Геры',
    'talk',
    talkClipDocument(lines[1].durationMs, {
      startMs: lines[1].speechStartMs,
      endMs: lines[1].speechEndMs,
    }, null, 'gera'),
  );
  clips.talkQuestion = await ensureClip(
    'Мирон и Гера — вопрос',
    'talk',
    talkClipDocument(lines[2].durationMs, {
      startMs: lines[2].speechStartMs,
      endMs: lines[2].speechEndMs,
    }, 'eyebrow-question', 'miron'),
  );
  clips.talkHappy = await ensureClip(
    'Мирон и Гера — радость',
    'talk',
    talkClipDocument(lines[3].durationMs, {
      startMs: lines[3].speechStartMs,
      endMs: lines[3].speechEndMs,
    }, 'expression-happy', 'gera'),
  );

  const sceneEndMs = sceneDurationSeconds * 1000;
  baseLayers[1].clips = [
    segment(clips.wave.id, 500, 2300, 180),
    segment(clips.idle.id, 2300, mironGreetingStart, 180),
    segment(clips.talkMironGreeting.id, mironGreetingStart, mironGreetingEnd, 120),
    segment(clips.idle.id, mironGreetingEnd, 4800, 180),
    segment(clips.blink.id, 4800, 7200, 180),
    segment(clips.idle.id, 7200, mironQuestionStart, 180),
    segment(clips.talkQuestion.id, mironQuestionStart, mironQuestionEnd, 120),
    segment(clips.idle.id, mironQuestionEnd, sceneEndMs, 180),
  ];
  baseLayers[2].clips = [
    segment(clips.idle.id, 0, 1200, 180),
    segment(clips.headTurn.id, 1200, 2800, 180),
    segment(clips.idle.id, 2800, geraGreetingStart, 180),
    segment(clips.talkGeraGreeting.id, geraGreetingStart, geraGreetingEnd, 120),
    segment(clips.idle.id, geraGreetingEnd, geraAnswerStart, 180),
    segment(clips.talkHappy.id, geraAnswerStart, geraAnswerEnd, 120),
    segment(clips.idle.id, geraAnswerEnd, 12000, 180),
    segment(clips.blink.id, 12000, 14400, 180),
    segment(clips.idle.id, 14400, sceneEndMs, 180),
  ];

  await request(`/scenes/${sceneId}/composition`, {
    method: 'PUT',
    body: { layers: baseLayers, dialogue: lines },
  });

  const render = await request(`/scenes/${sceneId}/render`, {
    method: 'POST',
    body: {
      outputProfileId,
      durationSeconds: sceneDurationSeconds,
    },
  });
  const job = await waitForJob(render.jobId);
  const outputFiles = job.output?.files ?? [];
  const video = outputFiles.find((file) => file.path.endsWith('.mp4'));
  if (video === undefined) {
    throw new Error(`Задача ${render.jobId} не опубликовала MP4: ${JSON.stringify(job.output)}`);
  }
  const renderedPath = join(repoRoot, 'storage', video.path);
  const deliverableRoot = join(artRoot, 'deliverables');
  mkdirSync(deliverableRoot, { recursive: true });
  const deliverablePath = join(deliverableRoot, 'miron-gera-fragment.mp4');
  copyFileSync(renderedPath, deliverablePath);

  const state = {
    projectId,
    sceneId,
    outputProfileId,
    jobId: render.jobId,
    sourceReference: manifest.sourceReference,
    profiles: {
      miron: mironProfileVersionId,
      gera: geraProfileVersionId,
    },
    voices: {
      miron: mironVoice.id,
      gera: geraVoice.id,
    },
    characters: {
      miron: miron.databaseId,
      gera: gera.databaseId,
    },
    clips: Object.fromEntries(
      Object.entries(clips).map(([key, clip]) => [key, clip.id]),
    ),
    dialogue: lines.map((line) => ({
      id: line.id,
      characterId: line.characterId,
      characterKey:
        line.characterId === miron.databaseId
          ? 'miron'
          : line.characterId === gera.databaseId
            ? 'gera'
            : null,
      voiceModelId: line.voiceModelId,
      voiceModelName:
        line.voiceModelId === mironVoice.id
          ? 'ru_RU-dmitri-medium'
          : line.voiceModelId === geraVoice.id
            ? 'ru_RU-irina-medium'
            : null,
      text: line.text,
      startMs: line.startMs,
      durationMs: line.durationMs,
      speechStartMs: line.speechStartMs,
      speechEndMs: line.speechEndMs,
      audioAssetId: line.audioAssetId,
    })),
    output: {
      renderedPath: video.path,
      deliverablePath: 'docs/art/characters/miron-gera/deliverables/miron-gera-fragment.mp4',
      sizeBytes: video.size,
    },
  };
  writeFileSync(
    join(artRoot, 'production-state.json'),
    `${JSON.stringify(state, null, 2)}\n`,
    'utf8',
  );
  console.log(JSON.stringify(state, null, 2));
}

await main();
