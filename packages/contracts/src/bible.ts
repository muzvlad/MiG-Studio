/**
 * Граница домена Project Bible (ADR-035).
 *
 * Bible хранит правила и художественные договорённости, а не структурированные
 * данные сущностей. Персонажи, канонические материалы и ассеты — нормализованные
 * сущности со своим lifecycle, и их данные не дублируются здесь.
 *
 * Проверка выполняется Zod-схемой секции, а не свободным JSON: секция — объект,
 * в котором запрещены ключи коллекций сущностей, технические параметры
 * производства и массивы объектов в любом месте. Правила для всех персонажей
 * (`characterRenderingRules`, `characterInteractionRules`) разрешены: это
 * художественные договорённости, а не записи конкретных персонажей.
 */
import { z } from 'zod';

/**
 * Ключи коллекций нормализованных сущностей.
 *
 * Сравнение нормализует регистр и разделители, поэтому `canonical_versions` и
 * `canonicalVersions` запрещаются одинаково.
 */
const FORBIDDEN_ENTITY_KEYS: ReadonlySet<string> = new Set([
  'character',
  'characters',
  'person',
  'persons',
  'cast',
  'canonicalasset',
  'canonicalassets',
  'canonicalversion',
  'canonicalversions',
  'asset',
  'assets',
  'episode',
  'episodes',
  'scene',
  'scenes',
  'job',
  'jobs',
]);

/**
 * Технические параметры производства.
 *
 * Их authoritative source — `production_settings` и `output_profiles`
 * (ADR-022, ADR-032); в Bible им не место.
 */
const FORBIDDEN_TECHNICAL_KEYS: ReadonlySet<string> = new Set([
  'fps',
  'framerate',
  'width',
  'height',
  'resolution',
  'aspectratio',
  'masterwidth',
  'masterheight',
  'masteraspectratio',
  'codec',
  'bitrate',
  'container',
  'exportcontainer',
  'rendersettings',
  'exportsettings',
  'productionsettings',
  'outputprofile',
  'outputprofiles',
  'subtitlesettings',
  'reframepolicy',
  'safearea',
  'durationseconds',
  'outputdirectory',
  'filepath',
]);

/** Нарушение границы секции Bible. */
export interface BibleSectionViolation {
  /** Путь к отклонённому полю внутри секции. */
  readonly path: readonly string[];
  /** Причина отклонения: `entity_collection` или `production_parameter`. */
  readonly reason: 'entity_collection' | 'production_parameter' | 'structured_collection';
}

/** Нормализует ключ секции: регистр и разделители не влияют на проверку. */
function normalizeKey(key: string): string {
  return key.toLowerCase().replace(/[\s_-]/g, '');
}

/**
 * Собирает нарушения границы секции.
 *
 * Обход рекурсивный: вложенный объект проверяется так же, как корневой, поэтому
 * запрещённый ключ нельзя спрятать в глубине раздела.
 */
export function collectBibleSectionViolations(
  section: Readonly<Record<string, unknown>>,
): BibleSectionViolation[] {
  const violations: BibleSectionViolation[] = [];
  walk(section, [], violations);
  return violations;
}

/** Рекурсивный обход значения секции. */
function walk(
  value: unknown,
  path: readonly string[],
  violations: BibleSectionViolation[],
): void {
  if (Array.isArray(value)) {
    value.forEach((item, index) => {
      if (isPlainObject(item)) {
        violations.push({
          path: [...path, String(index)],
          reason: 'structured_collection',
        });
        return;
      }
      walk(item, [...path, String(index)], violations);
    });
    return;
  }

  if (!isPlainObject(value)) {
    return;
  }

  for (const [key, child] of Object.entries(value)) {
    const normalized = normalizeKey(key);
    const childPath = [...path, key];

    if (FORBIDDEN_ENTITY_KEYS.has(normalized)) {
      violations.push({ path: childPath, reason: 'entity_collection' });
      continue;
    }

    if (FORBIDDEN_TECHNICAL_KEYS.has(normalized)) {
      violations.push({ path: childPath, reason: 'production_parameter' });
      continue;
    }

    walk(child, childPath, violations);
  }
}

/** Проверяет, что значение — объект без массивов. */
function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Текст отказа для конкретного нарушения. */
function violationMessage(violation: BibleSectionViolation): string {
  switch (violation.reason) {
    case 'entity_collection':
      return 'Секция Bible не содержит структурированных данных персонажей, канонических материалов и ассетов.';
    case 'production_parameter':
      return 'Секция Bible не содержит технических параметров производства.';
    case 'structured_collection':
      return 'Секция Bible не содержит структурированных списков: допустимы только правила и скаляры.';
  }
}

/**
 * Схема секции Bible.
 *
 * Секция — JSON-объект. Нарушение границы домена не является ошибкой формы
 * запроса: тело разбирается, но доменное правило отклоняет его с отдельным кодом.
 */
export const bibleSectionSchema = z
  .record(z.string(), z.unknown())
  .superRefine((section, context) => {
    for (const violation of collectBibleSectionViolations(section)) {
      context.addIssue({
        code: 'custom',
        message: violationMessage(violation),
        path: [...violation.path],
      });
    }
  });

/** Секция Bible: объект с художественными правилами. */
export type BibleSection = z.infer<typeof bibleSectionSchema>;

/**
 * Тело обновления Bible.
 *
 * Каждая переданная секция заменяется целиком (§7.2): обновление раздела
 * атомарно, поэтому пользовательские правки соседних разделов не теряются.
 */
export const bibleUpdateRequestSchema = z
  .object({
    visualStyle: bibleSectionSchema.optional(),
    scriptRules: bibleSectionSchema.optional(),
    metadata: bibleSectionSchema.optional(),
  })
  .refine(
    (body) =>
      body.visualStyle !== undefined ||
      body.scriptRules !== undefined ||
      body.metadata !== undefined,
    { message: 'Не передана ни одна секция Bible.' },
  );

/** Тело обновления Bible. */
export type BibleUpdateRequest = z.infer<typeof bibleUpdateRequestSchema>;

/** Ответ с содержимым Bible проекта. */
export const bibleResponseSchema = z.object({
  projectId: z.string().min(1),
  visualStyle: z.record(z.string(), z.unknown()),
  scriptRules: z.record(z.string(), z.unknown()),
  metadata: z.record(z.string(), z.unknown()),
  updatedAt: z.string().min(1),
});

/** Ответ с содержимым Bible проекта. */
export type BibleResponse = z.infer<typeof bibleResponseSchema>;
