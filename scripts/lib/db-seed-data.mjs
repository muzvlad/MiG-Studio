/**
 * Константы и значения seed-команды.
 *
 * Seed — отдельная идемпотентная bootstrap-команда, а не миграция
 * (`docs/DATABASE_SCHEMA.md` §7.1). Он создаёт только техническую основу студии:
 * проект «Мирон и Гера», Bible defaults, Production Settings defaults, два профиля
 * выдачи, реестр интеграций и `app_settings`.
 *
 * Seed не создаёт персонажей, биографии, изображения и фиктивные episode/job data:
 * любые такие данные были бы выдуманным пользовательским содержимым.
 *
 * Идентификатор проекта фиксирован: повторный запуск seed находит существующий
 * проект и не создаёт второй. Пользовательские правки Bible, Production Settings
 * и профилей при повторном запуске не перезаписываются.
 */

/** Идентификатор проекта по умолчанию. */
export const DEFAULT_PROJECT_ID = '6d9b0f1e-0000-4000-8000-000000000001';

/** Название проекта по умолчанию. */
export const DEFAULT_PROJECT_NAME = 'Мирон и Гера';

/**
 * Ключи реестра интеграций первого этапа (`docs/DATABASE_SCHEMA.md` §4.14).
 *
 * Статус `not_checked`: наличие инструмента проверяется отдельной операцией
 * проверки, seed не заявляет о доступности того, чего ещё не проверяли.
 */
export const INTEGRATION_REGISTRY = [
  { key: 'ffmpeg', displayName: 'FFmpeg', kind: 'media' },
  { key: 'comfyui', displayName: 'ComfyUI', kind: 'ai' },
  { key: 'opentoonz', displayName: 'OpenToonz', kind: 'animation' },
  { key: 'piper', displayName: 'Piper TTS', kind: 'tts' },
  { key: 'remotion', displayName: 'Remotion', kind: 'render' },
];

/** Bible defaults (`docs/DATABASE_SCHEMA.md` §4.2). */
export const BIBLE_VISUAL_STYLE = {
  coreStyle: '',
  lightingRules: '',
  colorPalette: [],
  sceneConstructionRules: '',
  characterRenderingRules: '',
  forbiddenVisualSolutions: [],
};

export const BIBLE_SCRIPT_RULES = {
  targetAudience: '',
  dialogueStyle: '',
  allowedHumor: '',
  lexiconConstraints: '',
  characterInteractionRules: '',
  episodeStructure: '',
};

/**
 * Production Settings defaults (`docs/DATABASE_SCHEMA.md` §4.17).
 *
 * Значения технические, не художественные: master-холст закреплён на
 * `1920×1080`/`16:9` (ADR-044), `fps` — 24. `threads: 0` означает «число потоков
 * определяет рантайм», `timeout_seconds` — верхняя граница одной операции.
 */
export const PRODUCTION_SETTINGS = {
  fps: 24,
  masterWidth: 1920,
  masterHeight: 1080,
  masterAspectRatio: '16:9',
  renderSettings: {
    quality: 'high',
    codec_preference: 'h264',
    threads: 0,
    timeout_seconds: 3600,
  },
  exportSettings: {
    default_container: 'mp4',
    default_subtitle_mode: 'none',
    output_directory_label: 'renders',
  },
  productionSettings: {
    safe_area: {
      top: 0.1,
      bottom: 0.1,
      left: 0.1,
      right: 0.1,
    },
  },
};

/**
 * Профили выдачи по умолчанию (`DEFAULT_OUTPUT_PROFILES`, ADR-032).
 *
 * Растр master-профиля обязан совпадать с `production_settings.master_*` — это
 * проверяется сервисным слоем при записи профиля и startup-диагностикой. Роль
 * жёстко связана с соотношением сторон: `master` — только `16:9`, `adapted` —
 * только `9:16` (ADR-044).
 */
export const DEFAULT_OUTPUT_PROFILES = [
  {
    role: 'master',
    name: 'Master 16:9',
    aspectRatio: '16:9',
    width: 1920,
    height: 1080,
    exportContainer: 'mp4',
    codec: 'h264',
    bitrate: '12M',
    subtitleSettings: {
      mode: 'none',
      fontFamily: 'Arial',
      fontSizePx: 48,
      marginPx: 24,
      language: 'ru-RU',
    },
    reframePolicy: {
      policy: 'fit_center_safe_area',
      safeArea: { top: 0.1, bottom: 0.1, left: 0.1, right: 0.1 },
    },
  },
  {
    role: 'adapted',
    name: 'Adapted 9:16',
    aspectRatio: '9:16',
    width: 1080,
    height: 1920,
    exportContainer: 'mp4',
    codec: 'h264',
    bitrate: '8M',
    subtitleSettings: {
      mode: 'none',
      fontFamily: 'Arial',
      fontSizePx: 48,
      marginPx: 24,
      language: 'ru-RU',
    },
    reframePolicy: {
      policy: 'fit_center_safe_area',
      safeArea: { top: 0.1, bottom: 0.1, left: 0.1, right: 0.1 },
    },
  },
];

/**
 * Глобальные настройки приложения (`docs/DATABASE_SCHEMA.md` §4.16).
 *
 * `quarantine_policy` намеренно НЕ создаётся: срок хранения и квота карантина
 * не назначены владельцем (ADR-046), а до их выбора автоочистка не выполняется.
 *
 * `log_retention_days` — срок хранения `job_logs` и `audit_logs` в днях
 * (ADR-057). Журнал операций удаления и карантина ротации не подлежит.
 *
 * `tool_paths` содержит пустые значения: путь к executable задаёт пользователь,
 * абсолютные пути в БД не попадают.
 */
export function buildAppSettings(projectId) {
  return [
    { key: 'active_project_id', value: projectId },
    { key: 'storage_root_label', value: 'default' },
    { key: 'theme', value: 'system' },
    { key: 'locale', value: 'ru-RU' },
    { key: 'tool_paths', value: { ffmpeg: '', piper: '', opentoonz: '' } },
    {
      key: 'import_limits',
      value: { max_file_bytes: 1073741824, max_batch_bytes: 5368709120 },
    },
    // Срок хранения журналов: 180 дней. Журнал операций удаления и карантина
    // ротации не подлежит и хранится бессрочно (ADR-057).
    { key: 'log_retention_days', value: 180 },
  ];
}
