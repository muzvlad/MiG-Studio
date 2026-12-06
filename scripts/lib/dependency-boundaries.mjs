/**
 * Проверка границ зависимостей workspace.
 *
 * Реализует проверки TC-03-01…TC-03-04 и правила ADR-002:
 * root-установка не тянет optional-компоненты, renderer изолирован отдельным
 * lockfile, serverные типы не утекают во frontend, циклов в графе нет.
 *
 * Модуль не зависит от внешних пакетов: используется только Node.js API.
 */
import { readFile, readdir, stat } from 'node:fs/promises';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

export const repoRoot = fileURLToPath(new URL('../..', import.meta.url));

const RENDERER_DIRECTORY = 'optional/remotion-renderer';
const RENDERER_PACKAGES = ['react', 'react-dom', 'remotion'];
const SOURCE_EXTENSIONS = new Set(['.ts', '.tsx', '.mts', '.cts', '.js', '.mjs', '.cjs', '.vue']);
const SOURCE_ROOTS = ['apps', 'packages', 'workers'];

/** Разрешённые внутренние зависимости по правилам ADR-002. */
const ALLOWED_INTERNAL_DEPENDENCIES = {
  '@mig-studio/shared': [],
  '@mig-studio/contracts': ['@mig-studio/shared'],
  '@mig-studio/database': ['@mig-studio/shared'],
  '@mig-studio/media-core': ['@mig-studio/shared'],
  '@mig-studio/integrations': ['@mig-studio/shared'],
  '@mig-studio/backend': [
    '@mig-studio/shared',
    '@mig-studio/contracts',
    '@mig-studio/database',
    '@mig-studio/media-core',
    '@mig-studio/integrations',
  ],
  '@mig-studio/frontend': ['@mig-studio/shared', '@mig-studio/contracts'],
  '@mig-studio/media-worker': [
    '@mig-studio/shared',
    '@mig-studio/contracts',
    '@mig-studio/media-core',
    '@mig-studio/integrations',
  ],
  '@mig-studio/python-worker': [],
};

/** Внешние пакеты, которых не должно быть в root-зависимостях (ADR-012, ADR-024). */
const FORBIDDEN_EXTERNAL_PACKAGES = [
  ...RENDERER_PACKAGES,
  '@remotion/cli',
  '@remotion/bundler',
  '@remotion/renderer',
  '@remotion/player',
  'comfyui',
  'piper-tts',
  'onnxruntime-node',
  'ffmpeg-static',
  'fluent-ffmpeg',
  'openai',
  '@anthropic-ai/sdk',
  '@google/generative-ai',
];

async function pathExists(path) {
  try {
    await stat(path);
    return true;
  } catch {
    return false;
  }
}

async function readJson(path) {
  return JSON.parse(await readFile(path, 'utf8'));
}

async function collectSourceFiles(directory) {
  const files = [];

  let entries;
  try {
    entries = await readdir(directory, { withFileTypes: true });
  } catch {
    return files;
  }

  for (const entry of entries) {
    if (entry.name === 'node_modules' || entry.name === 'dist') {
      continue;
    }

    const fullPath = join(directory, entry.name);
    if (entry.isDirectory()) {
      files.push(...(await collectSourceFiles(fullPath)));
      continue;
    }

    const extension = entry.name.slice(entry.name.lastIndexOf('.'));
    if (SOURCE_EXTENSIONS.has(extension)) {
      files.push(fullPath);
    }
  }

  return files;
}

async function collectWorkspaceManifests() {
  const manifests = [];

  for (const sourceRoot of SOURCE_ROOTS) {
    const directory = join(repoRoot, sourceRoot);
    let entries;
    try {
      entries = await readdir(directory, { withFileTypes: true });
    } catch {
      continue;
    }

    for (const entry of entries) {
      if (!entry.isDirectory()) {
        continue;
      }
      const manifestPath = join(directory, entry.name, 'package.json');
      if (await pathExists(manifestPath)) {
        manifests.push(await readJson(manifestPath));
      }
    }
  }

  return manifests;
}

function internalDependenciesOf(manifest) {
  const names = [
    ...Object.keys(manifest.dependencies ?? {}),
    ...Object.keys(manifest.devDependencies ?? {}),
    ...Object.keys(manifest.peerDependencies ?? {}),
    ...Object.keys(manifest.optionalDependencies ?? {}),
  ];
  return [...new Set(names)].filter((name) => name.startsWith('@mig-studio/'));
}

function findCycles(graph) {
  const cycles = [];
  const visiting = new Set();
  const visited = new Set();

  function visit(node, path) {
    if (visiting.has(node)) {
      const start = path.indexOf(node);
      cycles.push([...path.slice(start), node]);
      return;
    }
    if (visited.has(node)) {
      return;
    }

    visiting.add(node);
    for (const next of graph.get(node) ?? []) {
      visit(next, [...path, node]);
    }
    visiting.delete(node);
    visited.add(node);
  }

  for (const node of graph.keys()) {
    visit(node, []);
  }

  return cycles;
}

/**
 * Выполняет все проверки границ зависимостей.
 *
 * @returns {Promise<Array<{ id: string, title: string, ok: boolean, detail: string }>>}
 */
export async function runDependencyBoundaryChecks() {
  const results = [];
  const add = (id, title, ok, detail) => {
    results.push({ id, title, ok, detail });
  };

  const rootManifest = await readJson(join(repoRoot, 'package.json'));
  const workspaces = rootManifest.workspaces ?? [];

  // TC-03-02: renderer не объявлен в root workspaces.
  const workspaceGlobs = Array.isArray(workspaces) ? workspaces : workspaces.packages ?? [];
  const rendererInWorkspaces = workspaceGlobs.some((glob) =>
    String(glob).startsWith('optional') || String(glob).includes(RENDERER_DIRECTORY),
  );
  add(
    'TC-03-02',
    'Root package.json не объявляет renderer в workspaces',
    !rendererInWorkspaces,
    rendererInWorkspaces
      ? `в workspaces найдено: ${workspaceGlobs.join(', ')}`
      : `workspaces: ${workspaceGlobs.join(', ')}`,
  );

  // TC-03-01: root lockfile не содержит Remotion/React.
  const rootLockPath = join(repoRoot, 'package-lock.json');
  if (await pathExists(rootLockPath)) {
    const lockText = await readFile(rootLockPath, 'utf8');
    const found = RENDERER_PACKAGES.filter((name) => lockText.includes(`"node_modules/${name}":`));
    const foundRemotionScope = lockText.includes('"node_modules/@remotion/');
    const clean = found.length === 0 && !foundRemotionScope;
    add(
      'TC-03-01',
      'Root lockfile не содержит Remotion-зависимостей',
      clean,
      clean
        ? 'react, react-dom, remotion, @remotion/* отсутствуют'
        : `найдены: ${[...found, foundRemotionScope ? '@remotion/*' : null].filter(Boolean).join(', ')}`,
    );
  } else {
    add('TC-03-01', 'Root lockfile не содержит Remotion-зависимостей', false, 'package-lock.json отсутствует');
  }

  // TC-03-01 (фактическая установка): в root node_modules нет renderer-пакетов.
  const installedRendererPackages = [];
  for (const name of RENDERER_PACKAGES) {
    if (await pathExists(join(repoRoot, 'node_modules', name))) {
      installedRendererPackages.push(name);
    }
  }
  if (await pathExists(join(repoRoot, 'node_modules', '@remotion'))) {
    installedRendererPackages.push('@remotion/*');
  }
  add(
    'TC-03-01-INSTALL',
    'Root node_modules не содержит renderer-пакетов',
    installedRendererPackages.length === 0,
    installedRendererPackages.length === 0
      ? 'react, react-dom, remotion, @remotion/* не установлены'
      : `установлены: ${installedRendererPackages.join(', ')}`,
  );

  // TC-03-03: renderer имеет собственный lockfile.
  const rendererLockPath = join(repoRoot, RENDERER_DIRECTORY, 'package-lock.json');
  if (await pathExists(rendererLockPath)) {
    const rendererLock = await readFile(rendererLockPath, 'utf8');
    const hasRemotion = rendererLock.includes('"node_modules/remotion":');
    add(
      'TC-03-03',
      'Renderer имеет собственный lockfile',
      hasRemotion,
      hasRemotion
        ? `${RENDERER_DIRECTORY}/package-lock.json фиксирует версии Remotion`
        : `${RENDERER_DIRECTORY}/package-lock.json не содержит remotion`,
    );
  } else {
    add('TC-03-03', 'Renderer имеет собственный lockfile', false, `${RENDERER_DIRECTORY}/package-lock.json отсутствует`);
  }

  // TC-03-05 (предусловие): renderer не установлен — студия обязана работать без него.
  const rendererInstalled =
    (await pathExists(join(repoRoot, RENDERER_DIRECTORY, 'node_modules'))) ||
    (await pathExists(join(repoRoot, RENDERER_DIRECTORY, 'node_modules', 'remotion')));
  add(
    'TC-03-05-PRECONDITION',
    'Renderer не установлен (предусловие TC-03-05 и TC-03-06)',
    !rendererInstalled,
    rendererInstalled
      ? `${RENDERER_DIRECTORY}/node_modules существует: renderer установлен`
      : `${RENDERER_DIRECTORY}/node_modules отсутствует`,
  );

  // TC-03-06 (контракт): код отказа недоступности renderer'а объявлен в контрактах.
  const integrationsSource = join(repoRoot, 'packages', 'integrations', 'src', 'index.ts');
  let renderErrorCodeDeclared = false;
  if (await pathExists(integrationsSource)) {
    const integrationsText = await readFile(integrationsSource, 'utf8');
    renderErrorCodeDeclared = integrationsText.includes('RENDER_ADAPTER_UNAVAILABLE');
  }
  add(
    'TC-03-06-CONTRACT',
    'Контракт кода RENDER_ADAPTER_UNAVAILABLE объявлен в packages/integrations',
    renderErrorCodeDeclared,
    renderErrorCodeDeclared
      ? 'packages/integrations экспортирует RENDER_ADAPTER_UNAVAILABLE'
      : 'код RENDER_ADAPTER_UNAVAILABLE не найден в packages/integrations',
  );

  // TC-03-04: backend и packages не импортируют renderer-код.
  const importPattern = /(?:from|import|require)\s*\(?\s*['"](react|react-dom|remotion|@remotion\/[^'"]+)['"]/g;
  const offenders = [];
  for (const sourceRoot of SOURCE_ROOTS) {
    const files = await collectSourceFiles(join(repoRoot, sourceRoot));
    for (const file of files) {
      const text = await readFile(file, 'utf8');
      const matches = [...text.matchAll(importPattern)].map((match) => match[1]);
      if (matches.length > 0) {
        offenders.push(`${relative(repoRoot, file)} -> ${[...new Set(matches)].join(', ')}`);
      }
    }
  }
  add(
    'TC-03-04',
    'Backend и packages не содержат импорта renderer-кода',
    offenders.length === 0,
    offenders.length === 0 ? 'совпадений нет' : offenders.join('; '),
  );

  // ADR-002: матрица внутренних зависимостей.
  const manifests = await collectWorkspaceManifests();
  const matrixViolations = [];
  const graph = new Map();

  for (const manifest of manifests) {
    const name = manifest.name;
    const declared = internalDependenciesOf(manifest);
    graph.set(name, declared);

    const allowed = ALLOWED_INTERNAL_DEPENDENCIES[name];
    if (allowed === undefined) {
      matrixViolations.push(`${name}: нет записи в матрице допустимых зависимостей`);
      continue;
    }

    for (const dependency of declared) {
      if (!allowed.includes(dependency)) {
        matrixViolations.push(`${name} -> ${dependency} не разрешён правилами ADR-002`);
      }
    }
  }
  add(
    'ADR-002-MATRIX',
    'Внутренние зависимости соответствуют матрице ADR-002',
    matrixViolations.length === 0,
    matrixViolations.length === 0
      ? `проверено пакетов: ${manifests.length}`
      : matrixViolations.join('; '),
  );

  // ADR-002: в графе внутренних зависимостей нет циклов.
  const cycles = findCycles(graph);
  add(
    'ADR-002-CYCLES',
    'В графе workspace-зависимостей нет циклов',
    cycles.length === 0,
    cycles.length === 0
      ? `узлов: ${graph.size}`
      : cycles.map((cycle) => cycle.join(' -> ')).join('; '),
  );

  // ADR-031: renderer не участвует в root typecheck/build.
  const tsconfigViolations = [];
  for (const sourceRoot of SOURCE_ROOTS) {
    const files = await collectSourceFiles(join(repoRoot, sourceRoot));
    for (const file of files.filter((candidate) => candidate.endsWith('tsconfig.json'))) {
      const text = await readFile(file, 'utf8');
      if (text.includes(RENDERER_DIRECTORY) || text.includes('remotion-renderer')) {
        tsconfigViolations.push(relative(repoRoot, file));
      }
    }
  }
  add(
    'ADR-031-TSCONFIG',
    'Renderer не входит в tsconfig-ссылки основного приложения',
    tsconfigViolations.length === 0,
    tsconfigViolations.length === 0
      ? 'ссылок на optional/remotion-renderer нет'
      : tsconfigViolations.join(', '),
  );

  // ADR-012 / ADR-024: в root-зависимостях нет внешних AI/медиа-инструментов.
  if (await pathExists(rootLockPath)) {
    const lockText = await readFile(rootLockPath, 'utf8');
    const forbidden = FORBIDDEN_EXTERNAL_PACKAGES.filter((name) =>
      lockText.includes(`"node_modules/${name}":`),
    );
    add(
      'ADR-012-EXTERNAL',
      'Root-зависимости не содержат внешних AI/медиа-инструментов',
      forbidden.length === 0,
      forbidden.length === 0
        ? `проверено пакетов: ${FORBIDDEN_EXTERNAL_PACKAGES.length}`
        : `найдены: ${forbidden.join(', ')}`,
    );
  }

  return results;
}
