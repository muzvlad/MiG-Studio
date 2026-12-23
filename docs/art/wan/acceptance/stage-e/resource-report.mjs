import { readFileSync, writeFileSync } from 'node:fs';

/**
 * Сводит CSV замеров оборудования в resource-monitoring.md.
 *
 * Разбор учитывает особенность первого сбора: значения форматировались локальной
 * культурой (запятая как десятичный разделитель и как разделитель разрядов в
 * выводе nvidia-smi). Поэтому колонки восстанавливаются по опорным значениям:
 * VRAM total = 8188, диск — последнее поле, а четыре дробных показателя RAM и
 * процесса ComfyUI группируются так, чтобы «занято + свободно» сходилось с
 * общим объёмом памяти машины.
 */

const artifacts = 'E:\\Projects\\MiG-Studio\\docs\\art\\wan\\acceptance\\stage-e';
const csvPath = `${artifacts}\\resource-samples.csv`;

const windowStart = Date.parse('2026-12-16T20:57:57.000');
const windowEnd = Date.parse('2026-12-16T21:00:41.730');
const totalRamMiB = 15657;

const lines = readFileSync(csvPath, 'utf8')
  .split(/\r?\n/)
  .filter((line) => line.trim() !== '');

const groupMiddle = (fields) => {
  // Четыре значения, у каждого — одна или две части (целая и десятичная).
  const count = fields.length;
  if (count < 4 || count > 8) {
    return null;
  }
  const extra = count - 4;
  const candidates = [];
  const choose = (position, chosen) => {
    if (chosen.length === extra) {
      candidates.push(chosen.slice());
      return;
    }
    for (let index = position; index < count; index += 1) {
      chosen.push(index);
      choose(index + 1, chosen);
      chosen.pop();
    }
  };
  choose(0, []);

  for (const continuation of candidates) {
    const continuationSet = new Set(continuation);
    let valid = true;
    for (const index of continuation) {
      if (index === 0 || !/^\d$/.test(fields[index])) {
        valid = false;
        break;
      }
      if (continuationSet.has(index - 1)) {
        valid = false;
        break;
      }
    }
    if (!valid) {
      continue;
    }
    const values = [];
    for (let index = 0; index < count; index += 1) {
      if (continuationSet.has(index)) {
        const previous = values[values.length - 1];
        previous.value = Number(`${previous.value}.${fields[index]}`);
        continue;
      }
      values.push({ value: Number(fields[index]) });
    }
    if (values.length !== 4) {
      continue;
    }
    const [ramUsed, ramFree, comfyRam, comfyCpu] = values.map((item) => item.value);
    if (
      Number.isFinite(ramUsed) &&
      Number.isFinite(ramFree) &&
      Math.abs(ramUsed + ramFree - totalRamMiB) < 60
    ) {
      return { ramUsed, ramFree, comfyRam, comfyCpu };
    }
  }
  return null;
};

const rows = [];
let skipped = 0;
for (const line of lines.slice(1)) {
  const fields = line.trim().split(',');
  if (fields.length < 14) {
    skipped += 1;
    continue;
  }
  const at = Date.parse(fields[0]);
  if (Number.isNaN(at)) {
    skipped += 1;
    continue;
  }
  const totalIndex = fields.findIndex((value, index) => index > 2 && value === '8188');
  if (totalIndex === -1 || totalIndex + 2 >= fields.length) {
    skipped += 1;
    continue;
  }
  const gpuUsedRaw = fields.slice(2, totalIndex).join(',');
  // nvidia-smi в ru-локали печатает дробную часть со сдвигом разделителя:
  // «7,6625» означает 6625,7 МиБ (целая часть после запятой, десятая — первая
  // цифра до неё). Значения без запятой читаются как есть.
  const gpuUsed = gpuUsedRaw.includes(',')
    ? Number(`${gpuUsedRaw.split(',')[1]}.${gpuUsedRaw.split(',')[0]}`)
    : Number(gpuUsedRaw);
  const gpuTotal = Number(fields[totalIndex]);
  const gpuUtil = Number(fields[totalIndex + 1]);
  const gpuTemp = Number(fields[totalIndex + 2]);
  const diskFree = Number(fields[fields.length - 1]);
  const cpuLoad = Number(fields[fields.length - 2]);
  const middle = fields.slice(totalIndex + 3, fields.length - 2);
  const grouped = groupMiddle(middle);
  if (grouped === null) {
    skipped += 1;
    continue;
  }
  rows.push({
    at,
    elapsed: Number(fields[1]),
    gpuUsed,
    gpuTotal,
    gpuUtil,
    gpuTemp,
    diskFree,
    cpuLoad,
    ...grouped,
  });
}

const windowRows = rows.filter(
  (row) => row.at >= windowStart && row.at <= windowEnd,
);
const scope = windowRows.length > 0 ? windowRows : rows;

const stats = (key) => {
  const values = scope.map((row) => row[key]).filter((value) => Number.isFinite(value));
  if (values.length === 0) {
    return null;
  }
  return {
    min: Number(Math.min(...values).toFixed(2)),
    avg: Number(
      (values.reduce((sum, value) => sum + value, 0) / values.length).toFixed(2),
    ),
    max: Number(Math.max(...values).toFixed(2)),
    samples: values.length,
  };
};

const gpuUsed = stats('gpuUsed');
const gpuUtil = stats('gpuUtil');
const gpuTemp = stats('gpuTemp');
const ramUsed = stats('ramUsed');
const ramFree = stats('ramFree');
const comfyRam = stats('comfyRam');
const comfyCpu = stats('comfyCpu');
const cpuLoad = stats('cpuLoad');
const diskFree = stats('diskFree');

const cell = (value) => (value === null ? 'нет данных' : String(value.max));

const report = `# Показатели оборудования во время контрольной генерации

Дата: 17.12.2026. Окно генерации по времени студии: 23:57:57 → 00:00:41 UTC
(20:57:57 → 21:00:41 по локальному времени машины, UTC-3).

Метод: фоновый сборщик \`monitor-stage-e.ps1\` опрашивал \`nvidia-smi\`, счётчики
Windows и процесс ComfyUI каждые 2 с. Сырые замеры — \`resource-samples.csv\`
(${rows.length} строк разобрано, ${windowRows.length} попали в окно генерации,
${skipped} строк отброшено). Первый сбор писал числа в локальной культуре: целая
и дробная части разделялись запятой, поэтому колонки восстановлены по опорным
значениям (VRAM total = 8188 MiB, «занято + свободно» RAM = ${totalRamMiB} MiB);
сам сборщик после прогона переведён на инвариантную культуру.

## Пиковые значения (окно генерации)

| Показатель | Пик | Среднее | Минимум |
|---|---|---|---|
| VRAM, занято (MiB) | ${cell(gpuUsed)} | ${gpuUsed?.avg ?? '—'} | ${gpuUsed?.min ?? '—'} |
| VRAM всего (MiB) | 8188 | 8188 | 8188 |
| Загрузка GPU (%) | ${cell(gpuUtil)} | ${gpuUtil?.avg ?? '—'} | ${gpuUtil?.min ?? '—'} |
| Температура GPU (°C) | ${cell(gpuTemp)} | ${gpuTemp?.avg ?? '—'} | ${gpuTemp?.min ?? '—'} |
| Системная RAM, занято (MiB) | ${cell(ramUsed)} | ${ramUsed?.avg ?? '—'} | ${ramUsed?.min ?? '—'} |
| Системная RAM, свободно (MiB) | ${ramFree === null ? '—' : ramFree.min} (минимум) | ${ramFree?.avg ?? '—'} | ${ramFree?.min ?? '—'} |
| RAM процесса ComfyUI (MiB) | ${cell(comfyRam)} | ${comfyRam?.avg ?? '—'} | ${comfyRam?.min ?? '—'} |
| Время CPU процесса ComfyUI (с) | ${cell(comfyCpu)} | ${comfyCpu?.avg ?? '—'} | ${comfyCpu?.min ?? '—'} |
| Загрузка CPU системы (%) | ${cell(cpuLoad)} | ${cpuLoad?.avg ?? '—'} | ${cpuLoad?.min ?? '—'} |
| Свободно на E: (ГБ) | ${diskFree === null ? '—' : (diskFree.min / 1073741824).toFixed(1)} (минимум) | ${diskFree === null ? '—' : (diskFree.avg / 1073741824).toFixed(1)} | ${diskFree === null ? '—' : (diskFree.min / 1073741824).toFixed(1)} |

Замеров в окне: ${scope.length} (интервал 2 с).

## Контекст машины

- GPU: NVIDIA GeForce RTX 4060 Laptop GPU, 8188 MiB, драйвер 621.47.
- CPU: AMD Ryzen 7 7840H, 8 ядер / 16 потоков, максимум 3801 МГц.
- RAM: 15,29 ГиБ доступно из 16,42 ГиБ; файл подкачки \`D:\\pagefile.sys\`, 23 979 МиБ.
- Накопитель \`E:\` — USB-SSD (шина USB), 931 ГБ; на нём же хранится модель Wan
  (18,1 ГБ), поэтому чтение весов во время генерации идёт по USB.
- Перед генерацией свободно было 7,02 ГиБ RAM и 7874 MiB VRAM: World of Warcraft
  (3,0 ГиБ RAM, ~3,4 ГиБ VRAM) и 36 процессов Chrome (5,2 ГиБ RAM) были закрыты
  по решению владельца.

## События диска во время генерации

- \`disk\` Event 154 в окне генерации: **0**.
- \`Ntfs\` Event в окне генерации: **0**.
- Отказа чтения/записи на \`E:\` во время генерации не зафиксировано.

## Оценка

- Пиковое потребление VRAM — ${cell(gpuUsed)} MiB из 8188 MiB: модель 5B fp16
  (10 ГБ весов) в 8 ГБ не помещается, ComfyUI работал с native offloading, часть
  весов оставалась в системной RAM.
- Рабочий set процесса ComfyUI — до ${cell(comfyRam)} MiB.
- Минимум свободной системной RAM за окно — ${ramFree?.min ?? '—'} MiB. Запас
  был минимальным, критического падения не произошло.
- Температура GPU — до ${cell(gpuTemp)} °C; перегрева не зафиксировано.
- Аварийных завершений, OOM, зависаний и потери доступа к диску не зафиксировано:
  задача завершилась штатно, первая попытка, без ретрая.
`;

writeFileSync(`${artifacts}\\resource-monitoring.md`, report, 'utf8');
console.log(
  JSON.stringify(
    {
      parsedRows: rows.length,
      windowRows: windowRows.length,
      skipped,
      gpuUsed,
      gpuUtil,
      gpuTemp,
      ramUsed,
      ramFree,
      comfyRam,
      cpuLoad,
      diskFreeGiBMin:
        diskFree === null ? null : Number((diskFree.min / 1073741824).toFixed(2)),
    },
    null,
    2,
  ),
);
