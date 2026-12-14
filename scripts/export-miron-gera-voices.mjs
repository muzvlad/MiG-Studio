import { createHash } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * Выгружает локальные голоса фрагмента отдельными файлами.
 *
 * Источник — ассеты реплик, зарегистрированные при рендере; раскладка по
 * сцене берётся из `production-state.json`, поэтому треки совпадают с
 * таймингом итогового MP4.
 */

const repoRoot = fileURLToPath(new URL('..', import.meta.url));
const artRoot = join(repoRoot, 'docs', 'art', 'characters', 'miron-gera');
const statePath = join(artRoot, 'production-state.json');
const voicesRoot = join(artRoot, 'deliverables', 'voices');
const storageAssetsRoot = join(repoRoot, 'storage', 'assets');
const tailMs = 250;

/** Латинские имена реплик: файлы не должны зависеть от кодировки пути. */
const LINE_SLUGS = {
  'Привет, Гера!': 'hello-gera',
  'Привет, Мирон!': 'hello-miron',
  'Как дела?': 'how-are-you',
  'У меня всё хорошо!': 'all-good',
};

/** Читает состояние производства. */
function readState() {
  return JSON.parse(readFileSync(statePath, 'utf8'));
}

/** Возвращает WAV ассета реплики. */
function findLineWav(projectId, assetId) {
  const assetRoot = join(storageAssetsRoot, projectId, assetId);
  if (!existsSync(assetRoot)) {
    throw new Error(`Ассет реплики не найден: ${assetRoot}`);
  }
  const wav = readdirSync(assetRoot).find((name) => name.endsWith('.wav'));
  if (wav === undefined) {
    throw new Error(`В ассете реплики нет WAV: ${assetRoot}`);
  }
  return join(assetRoot, wav);
}

/** Разбирает PCM16 WAV: заголовок и данные сэмплов. */
function readPcm16Wav(path) {
  const buffer = readFileSync(path);
  const channels = buffer.readUInt16LE(22);
  const sampleRate = buffer.readUInt32LE(24);
  const bitsPerSample = buffer.readUInt16LE(34);
  if (bitsPerSample !== 16 || channels !== 1) {
    throw new Error(`Ожидался моно PCM16 WAV: ${path}`);
  }
  let offset = 12;
  while (offset + 8 <= buffer.length) {
    const chunkId = buffer.toString('ascii', offset, offset + 4);
    const chunkSize = buffer.readUInt32LE(offset + 4);
    if (chunkId === 'data') {
      const start = offset + 8;
      return {
        sampleRate,
        samples: buffer.subarray(start, Math.min(buffer.length, start + chunkSize)),
      };
    }
    offset += 8 + chunkSize + (chunkSize % 2);
  }
  throw new Error(`В WAV нет блока data: ${path}`);
}

/** Собирает моно PCM16 WAV из массива сэмплов. */
function writePcm16Wav(path, sampleRate, samples) {
  const header = Buffer.alloc(44);
  const dataSize = samples.length * 2;
  header.write('RIFF', 0, 'ascii');
  header.writeUInt32LE(36 + dataSize, 4);
  header.write('WAVE', 8, 'ascii');
  header.write('fmt ', 12, 'ascii');
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(1, 22);
  header.writeUInt32LE(sampleRate, 24);
  header.writeUInt32LE(sampleRate * 2, 28);
  header.writeUInt16LE(2, 32);
  header.writeUInt16LE(16, 34);
  header.write('data', 36, 'ascii');
  header.writeUInt32LE(dataSize, 40);
  writeFileSync(path, Buffer.concat([header, samples]));
}

/** Собирает имя файла реплики из ключа персонажа, номера и текста. */
function lineFileName(characterKey, index, text) {
  const slug = LINE_SLUGS[text] ?? 'line';
  return `${characterKey}-line-${String(index).padStart(2, '0')}-${slug}.wav`;
}

async function main() {
  const state = readState();
  const characters = state.characters ?? {};
  mkdirSync(voicesRoot, { recursive: true });

  const characterOrder = Object.keys(characters);
  const tracks = new Map(
    characterOrder.map((key) => [key, { lines: [], sampleRate: 22050 }]),
  );
  const manifestLines = [];
  const lineCounter = new Map(characterOrder.map((key) => [key, 0]));

  for (const line of state.dialogue) {
    const characterKey = line.characterKey ?? null;
    if (characterKey === null || !tracks.has(characterKey)) {
      throw new Error(`Неизвестный персонаж реплики ${line.id}`);
    }
    const index = (lineCounter.get(characterKey) ?? 0) + 1;
    lineCounter.set(characterKey, index);
    const source = findLineWav(state.projectId, line.audioAssetId);
    const { sampleRate, samples } = readPcm16Wav(source);
    const target = join(voicesRoot, lineFileName(characterKey, index, line.text));
    copyFileSync(source, target);
    const track = tracks.get(characterKey);
    track.sampleRate = sampleRate;
    track.lines.push({ line, samples });
    manifestLines.push({
      id: line.id,
      characterKey,
      text: line.text,
      startMs: line.startMs,
      durationMs: line.durationMs,
      speechStartMs: line.speechStartMs,
      speechEndMs: line.speechEndMs,
      voiceModelName: line.voiceModelName ?? null,
      file: `voices/${basename(target)}`,
      sha256: createHash('sha256').update(readFileSync(target)).digest('hex'),
    });
  }

  const manifestTracks = [];
  for (const [characterKey, track] of tracks) {
    const totalSamples = Math.ceil(
      ((track.lines.at(-1).line.startMs + track.lines.at(-1).line.durationMs + tailMs) *
        track.sampleRate) /
        1000,
    );
    const trackSamples = Buffer.alloc(totalSamples * 2);
    for (const { line, samples } of track.lines) {
      const offset = Math.round((line.startMs * track.sampleRate) / 1000) * 2;
      samples.copy(trackSamples, offset, 0, Math.min(samples.length, totalSamples * 2 - offset));
    }
    const target = join(voicesRoot, `${characterKey}-voice-track.wav`);
    writePcm16Wav(target, track.sampleRate, trackSamples);
    manifestTracks.push({
      characterKey,
      file: `voices/${basename(target)}`,
      durationMs: Math.round((totalSamples / track.sampleRate) * 1000),
      sampleRate: track.sampleRate,
      channels: 1,
      bitsPerSample: 16,
      sha256: createHash('sha256').update(readFileSync(target)).digest('hex'),
      lines: track.lines.map((item) => item.line.id),
    });
  }

  const manifest = {
    sourceJobId: state.jobId,
    sourceFragment: 'docs/art/characters/miron-gera/deliverables/miron-gera-fragment.mp4',
    note: 'Треки персонажей расставлены по тем же таймингам, что и реплики в итоговом MP4.',
    lines: manifestLines,
    tracks: manifestTracks,
  };
  writeFileSync(
    join(voicesRoot, 'voices.json'),
    `${JSON.stringify(manifest, null, 2)}\n`,
    'utf8',
  );
  console.log(JSON.stringify(manifest, null, 2));
}

await main();
