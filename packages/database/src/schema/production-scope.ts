/**
 * Производственная область схемы: задачи, журнал выполнения, попытки выполнения,
 * реестр TTS voice-моделей, реестр моделей генерации изображений, реестр
 * видеомоделей и варианты видео.
 *
 * Соответствие: `docs/DATABASE_SCHEMA.md` §4.12, §4.13, §4.18, §4.19, §4.21,
 * §4.33, §4.34.
 */
import {
  COMMERCIAL_USE_STATUS_VALUES,
  GENERATION_MODEL_PROVIDER_VALUES,
  GENERATION_MODEL_STATUS_VALUES,
  JOB_ATTEMPT_STATUS_VALUES,
  JOB_LOG_LEVEL_VALUES,
  JOB_STATUS_VALUES,
  VIDEO_GENERATION_MODE_VALUES,
  VIDEO_GENERATION_PROFILE_VALUES,
  VIDEO_MODEL_PROVIDER_VALUES,
  VIDEO_MODEL_STATUS_VALUES,
  VIDEO_VARIANT_DECISION_VALUES,
  VOICE_MODEL_PROVIDER_VALUES,
  VOICE_MODEL_STATUS_VALUES,
} from '@mig-studio/shared';
import { sql } from 'drizzle-orm';
import {
  check,
  foreignKey,
  index,
  integer,
  real,
  sqliteTable,
  text,
  uniqueIndex,
} from 'drizzle-orm/sqlite-core';

import {
  atLeastCheck,
  inListCheck,
  jsonValidCheck,
  nonNegativeCheck,
  notEarlierThanCheck,
  positiveCheck,
  rangeCheck,
  sha256LengthCheck,
} from './checks.js';

import { assets, episodes, scenes } from './content-scope.js';
import { projects } from './project-scope.js';

/**
 * `jobs` — задача студии (§4.12).
 *
 * `jobs.project_id` использует `ON DELETE NO ACTION`, а не `SET NULL` (ADR-049):
 * `SET NULL` обнулил бы `project_id` при непустом `episode_id`/`scene_id` и нарушил
 * CHECK-ограничения, из-за чего удаление проекта падало бы с `CHECK constraint failed`
 * вместо отказа по внешнему ключу.
 */
export const jobs = sqliteTable(
  'jobs',
  {
    id: text('id').primaryKey(),
    projectId: text('project_id'),
    episodeId: text('episode_id'),
    sceneId: text('scene_id'),
    type: text('type').notNull(),
    status: text('status', { enum: JOB_STATUS_VALUES }).notNull(),
    progress: integer('progress').notNull(),
    inputJson: text('input_json').notNull(),
    outputJson: text('output_json'),
    errorCode: text('error_code'),
    errorMessage: text('error_message'),
    attempts: integer('attempts').notNull().default(0),
    maxAttempts: integer('max_attempts').notNull().default(1),
    cancelRequestedAt: integer('cancel_requested_at'),
    workerId: text('worker_id'),
    protocolVersion: text('protocol_version'),
    idempotencyKey: text('idempotency_key'),
    createdAt: integer('created_at').notNull(),
    startedAt: integer('started_at'),
    finishedAt: integer('finished_at'),
    heartbeatAt: integer('heartbeat_at'),
  },
  (table) => [
    index('idx_jobs_status_created').on(table.status, table.createdAt),
    index('idx_jobs_project_created').on(table.projectId, table.createdAt),
    index('idx_jobs_episode').on(table.episodeId),
    index('idx_jobs_scene').on(table.sceneId),
    uniqueIndex('uq_jobs_idempotency')
      .on(table.type, table.idempotencyKey)
      .where(sql`${table.idempotencyKey} is not null`),
    foreignKey({
      columns: [table.projectId],
      foreignColumns: [projects.id],
      name: 'fk_jobs_projects',
    })
      .onDelete('no action')
      .onUpdate('no action'),
    foreignKey({
      columns: [table.projectId, table.episodeId],
      foreignColumns: [episodes.projectId, episodes.id],
      name: 'fk_jobs_episodes_scope',
    })
      .onDelete('no action')
      .onUpdate('no action'),
    foreignKey({
      columns: [table.projectId, table.sceneId],
      foreignColumns: [scenes.projectId, scenes.id],
      name: 'fk_jobs_scenes_scope',
    })
      .onDelete('no action')
      .onUpdate('no action'),
    check('chk_jobs_status', inListCheck(table.status, JOB_STATUS_VALUES)),
    check('chk_jobs_progress', rangeCheck(table.progress, 0, 100)),
    check('chk_jobs_attempts', nonNegativeCheck(table.attempts)),
    check('chk_jobs_max_attempts', positiveCheck(table.maxAttempts)),
    check('chk_jobs_input_json', jsonValidCheck(table.inputJson)),
    check('chk_jobs_output_json', jsonValidCheck(table.outputJson)),
    check(
      'chk_jobs_episode_requires_project',
      sql`${table.episodeId} is null or ${table.projectId} is not null`,
    ),
    check(
      'chk_jobs_scene_requires_project',
      sql`${table.sceneId} is null or ${table.projectId} is not null`,
    ),
  ],
);

/**
 * `job_logs` — append-only журнал выполнения задачи (§4.13).
 *
 * `attempt_id` намеренно не имеет внешнего ключа: строки `job_attempts` удаляются
 * cascade вместе с job, а ссылка на удалённую попытку должна пережить её удаление.
 */
export const jobLogs = sqliteTable(
  'job_logs',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    jobId: text('job_id').notNull(),
    level: text('level', { enum: JOB_LOG_LEVEL_VALUES }).notNull(),
    message: text('message').notNull(),
    dataJson: text('data_json'),
    attemptId: text('attempt_id'),
    createdAt: integer('created_at').notNull(),
  },
  (table) => [
    index('idx_job_logs_job_created').on(table.jobId, table.id),
    foreignKey({
      columns: [table.jobId],
      foreignColumns: [jobs.id],
      name: 'fk_job_logs_jobs',
    })
      .onDelete('cascade')
      .onUpdate('no action'),
    check('chk_job_logs_level', inListCheck(table.level, JOB_LOG_LEVEL_VALUES)),
    check('chk_job_logs_data_json', jsonValidCheck(table.dataJson)),
  ],
);

/**
 * `job_attempts` — попытки выполнения задачи (§4.21).
 *
 * `seq` объявлен `INTEGER PRIMARY KEY AUTOINCREMENT`: SQLite в этом режиме гарантирует,
 * что значение никогда не переиспользуется, даже после удаления строк, поэтому
 * fencing token строго монотонен во всей базе.
 */
export const jobAttempts = sqliteTable(
  'job_attempts',
  {
    seq: integer('seq').primaryKey({ autoIncrement: true }),
    id: text('id').notNull(),
    jobId: text('job_id').notNull(),
    attemptNumber: integer('attempt_number').notNull(),
    workerId: text('worker_id'),
    status: text('status', { enum: JOB_ATTEMPT_STATUS_VALUES }).notNull(),
    tempDir: text('temp_dir'),
    cancelRequestedAt: integer('cancel_requested_at'),
    startedAt: integer('started_at'),
    finishedAt: integer('finished_at'),
    resultManifestJson: text('result_manifest_json'),
    createdAt: integer('created_at').notNull(),
    updatedAt: integer('updated_at').notNull(),
  },
  (table) => [
    uniqueIndex('uq_job_attempts_id').on(table.id),
    uniqueIndex('uq_job_attempts_job_number').on(table.jobId, table.attemptNumber),
    index('idx_job_attempts_job_seq').on(table.jobId, table.seq),
    index('idx_job_attempts_status').on(table.status, table.createdAt),
    foreignKey({
      columns: [table.jobId],
      foreignColumns: [jobs.id],
      name: 'fk_job_attempts_jobs',
    })
      .onDelete('cascade')
      .onUpdate('no action'),
    check('chk_job_attempts_attempt_number', atLeastCheck(table.attemptNumber, 1)),
    check('chk_job_attempts_status', inListCheck(table.status, JOB_ATTEMPT_STATUS_VALUES)),
    check('chk_job_attempts_result_manifest_json', jsonValidCheck(table.resultManifestJson)),
    check('chk_job_attempts_updated_at', notEarlierThanCheck(table.updatedAt, table.createdAt)),
  ],
);

/**
 * `voice_models` — реестр TTS voice-моделей с лицензионной цепочкой (§4.18).
 *
 * Два partial unique index вместо одного составного (`project_id`, `name`, `version`):
 * в SQLite unique index не запрещает несколько строк с `NULL` в `project_id`,
 * а глобальные и проектные модели требуют разных правил уникальности (ADR-036).
 */
export const voiceModels = sqliteTable(
  'voice_models',
  {
    id: text('id').primaryKey(),
    projectId: text('project_id'),
    name: text('name').notNull(),
    provider: text('provider', { enum: VOICE_MODEL_PROVIDER_VALUES }).notNull(),
    language: text('language').notNull(),
    version: text('version').notNull(),
    modelFileName: text('model_file_name').notNull(),
    voicesRootLabel: text('voices_root_label').notNull(),
    modelCardAssetId: text('model_card_asset_id').notNull(),
    datasetLicense: text('dataset_license').notNull(),
    baseModel: text('base_model').notNull(),
    trainingChainJson: text('training_chain_json').notNull(),
    commercialUseStatus: text('commercial_use_status', { enum: COMMERCIAL_USE_STATUS_VALUES }).notNull(),
    status: text('status', { enum: VOICE_MODEL_STATUS_VALUES }).notNull(),
    createdAt: integer('created_at').notNull(),
    updatedAt: integer('updated_at').notNull(),
  },
  (table) => [
    uniqueIndex('uq_voice_models_global_identity')
      .on(table.provider, table.name, table.version)
      .where(sql`${table.projectId} is null`),
    uniqueIndex('uq_voice_models_project_identity')
      .on(table.projectId, table.name, table.version)
      .where(sql`${table.projectId} is not null`),
    index('idx_voice_models_language_status').on(table.language, table.status),
    index('idx_voice_models_commercial_use').on(table.commercialUseStatus),
    foreignKey({
      columns: [table.projectId],
      foreignColumns: [projects.id],
      name: 'fk_voice_models_projects',
    })
      .onDelete('set null')
      .onUpdate('no action'),
    foreignKey({
      columns: [table.modelCardAssetId],
      foreignColumns: [assets.id],
      name: 'fk_voice_models_assets',
    })
      .onDelete('restrict')
      .onUpdate('no action'),
    check('chk_voice_models_provider', inListCheck(table.provider, VOICE_MODEL_PROVIDER_VALUES)),
    check(
      'chk_voice_models_commercial_use_status',
      inListCheck(table.commercialUseStatus, COMMERCIAL_USE_STATUS_VALUES),
    ),
    check('chk_voice_models_status', inListCheck(table.status, VOICE_MODEL_STATUS_VALUES)),
    check('chk_voice_models_training_chain_json', jsonValidCheck(table.trainingChainJson)),
    check('chk_voice_models_updated_at', notEarlierThanCheck(table.updatedAt, table.createdAt)),
  ],
);

/**
 * `generation_models` — реестр моделей генерации изображений (§4.19).
 *
 * Таблица устроена как `voice_models`: у модели есть лицензионная цепочка,
 * а результат генерации несёт её в метаданных материала. Модель — не «файл в
 * папке ComfyUI», а запись, которую пользователь подтвердил и которой
 * разрешил пользоваться.
 *
 * Два partial unique index вместо одного составного (`project_id`, `name`,
 * `version`): в SQLite unique index не запрещает несколько строк с `NULL` в
 * `project_id`, а глобальные и проектные модели требуют разных правил
 * уникальности (ADR-036).
 */
export const generationModels = sqliteTable(
  'generation_models',
  {
    id: text('id').primaryKey(),
    projectId: text('project_id'),
    name: text('name').notNull(),
    provider: text('provider', { enum: GENERATION_MODEL_PROVIDER_VALUES }).notNull(),
    version: text('version').notNull(),
    /** Имя файла чекпойнта в каталоге `models/checkpoints` ComfyUI. */
    modelFileName: text('model_file_name').notNull(),
    /** Идентификатор лицензии: `CC-BY-4.0`, `creativeml-openrail-m`, и т. п. */
    licenseId: text('license_id').notNull(),
    /** Краткое содержание лицензии, понятное без внешнего источника. */
    licenseSummary: text('license_summary').notNull(),
    /** Источник модели: страница карточки модели или репозиторий. */
    sourceUrl: text('source_url').notNull(),
    commercialUseStatus: text('commercial_use_status', { enum: COMMERCIAL_USE_STATUS_VALUES }).notNull(),
    status: text('status', { enum: GENERATION_MODEL_STATUS_VALUES }).notNull(),
    createdAt: integer('created_at').notNull(),
    updatedAt: integer('updated_at').notNull(),
  },
  (table) => [
    uniqueIndex('uq_generation_models_global_identity')
      .on(table.provider, table.name, table.version)
      .where(sql`${table.projectId} is null`),
    uniqueIndex('uq_generation_models_project_identity')
      .on(table.projectId, table.name, table.version)
      .where(sql`${table.projectId} is not null`),
    index('idx_generation_models_status').on(table.status),
    index('idx_generation_models_commercial_use').on(table.commercialUseStatus),
    foreignKey({
      columns: [table.projectId],
      foreignColumns: [projects.id],
      name: 'fk_generation_models_projects',
    })
      .onDelete('set null')
      .onUpdate('no action'),
    check(
      'chk_generation_models_provider',
      inListCheck(table.provider, GENERATION_MODEL_PROVIDER_VALUES),
    ),
    check(
      'chk_generation_models_commercial_use_status',
      inListCheck(table.commercialUseStatus, COMMERCIAL_USE_STATUS_VALUES),
    ),
    check(
      'chk_generation_models_status',
      inListCheck(table.status, GENERATION_MODEL_STATUS_VALUES),
    ),
    check('chk_generation_models_updated_at', notEarlierThanCheck(table.updatedAt, table.createdAt)),
  ],
);

/**
 * `video_models` — реестр наборов файлов локального видеодвижка (§4.33).
 *
 * Набор состоит из трёх компонентов: модель диффузии, текстовый энкодер и VAE.
 * У каждого компонента зафиксированы размер и SHA-256: недокачанный файл
 * ComfyUI принимает в очередь и падает уже на середине генерации, поэтому
 * готовность модели считается собственной проверкой файла, а не списками
 * ComfyUI.
 *
 * Лицензионная цепочка устроена как у `generation_models` и `voice_models`:
 * без неё нельзя ответить на вопрос «можно ли это использовать».
 */
export const videoModels = sqliteTable(
  'video_models',
  {
    id: text('id').primaryKey(),
    projectId: text('project_id'),
    name: text('name').notNull(),
    provider: text('provider', { enum: VIDEO_MODEL_PROVIDER_VALUES }).notNull(),
    version: text('version').notNull(),
    /** Имя файла модели диффузии в `models/diffusion_models`. */
    diffusionModelFileName: text('diffusion_model_file_name').notNull(),
    /** Ожидаемый размер файла модели диффузии, байты. */
    diffusionModelSizeBytes: integer('diffusion_model_size_bytes').notNull(),
    /** Ожидаемый SHA-256 файла модели диффузии. */
    diffusionModelSha256: text('diffusion_model_sha256').notNull(),
    /** Имя файла текстового энкодера в `models/text_encoders`. */
    textEncoderFileName: text('text_encoder_file_name').notNull(),
    /** Ожидаемый размер файла текстового энкодера, байты. */
    textEncoderSizeBytes: integer('text_encoder_size_bytes').notNull(),
    /** Ожидаемый SHA-256 файла текстового энкодера. */
    textEncoderSha256: text('text_encoder_sha256').notNull(),
    /** Имя файла VAE в `models/vae`. */
    vaeFileName: text('vae_file_name').notNull(),
    /** Ожидаемый размер файла VAE, байты. */
    vaeSizeBytes: integer('vae_size_bytes').notNull(),
    /** Ожидаемый SHA-256 файла VAE. */
    vaeSha256: text('vae_sha256').notNull(),
    licenseId: text('license_id').notNull(),
    licenseSummary: text('license_summary').notNull(),
    sourceUrl: text('source_url').notNull(),
    commercialUseStatus: text('commercial_use_status', { enum: COMMERCIAL_USE_STATUS_VALUES }).notNull(),
    status: text('status', { enum: VIDEO_MODEL_STATUS_VALUES }).notNull(),
    createdAt: integer('created_at').notNull(),
    updatedAt: integer('updated_at').notNull(),
  },
  (table) => [
    uniqueIndex('uq_video_models_global_identity')
      .on(table.provider, table.name, table.version)
      .where(sql`${table.projectId} is null`),
    uniqueIndex('uq_video_models_project_identity')
      .on(table.projectId, table.name, table.version)
      .where(sql`${table.projectId} is not null`),
    index('idx_video_models_status').on(table.status),
    index('idx_video_models_commercial_use').on(table.commercialUseStatus),
    foreignKey({
      columns: [table.projectId],
      foreignColumns: [projects.id],
      name: 'fk_video_models_projects',
    })
      .onDelete('set null')
      .onUpdate('no action'),
    check('chk_video_models_provider', inListCheck(table.provider, VIDEO_MODEL_PROVIDER_VALUES)),
    check(
      'chk_video_models_commercial_use_status',
      inListCheck(table.commercialUseStatus, COMMERCIAL_USE_STATUS_VALUES),
    ),
    check('chk_video_models_status', inListCheck(table.status, VIDEO_MODEL_STATUS_VALUES)),
    check('chk_video_models_diffusion_model_size', positiveCheck(table.diffusionModelSizeBytes)),
    check('chk_video_models_text_encoder_size', positiveCheck(table.textEncoderSizeBytes)),
    check('chk_video_models_vae_size', positiveCheck(table.vaeSizeBytes)),
    check('chk_video_models_diffusion_model_sha256', sha256LengthCheck(table.diffusionModelSha256)),
    check('chk_video_models_text_encoder_sha256', sha256LengthCheck(table.textEncoderSha256)),
    check('chk_video_models_vae_sha256', sha256LengthCheck(table.vaeSha256)),
    check('chk_video_models_updated_at', notEarlierThanCheck(table.updatedAt, table.createdAt)),
  ],
);

/**
 * `video_variants` — варианты видео сцены (§4.34).
 *
 * Вариант — это клип, полученный одной попыткой генерации: он помнит модель,
 * параметры, seed и решение пользователя. Вариант создаётся вместе с задачей и
 * остаётся, даже если задача завершилась ошибкой: неудачный прогон — тоже
 * результат, о котором нужно помнить.
 *
 * Решение (`accepted`/`rejected`) принадлежит пользователю: автоматическая
 * приёмка означала бы, что студия сама решает, годится ли кадр.
 */
export const videoVariants = sqliteTable(
  'video_variants',
  {
    id: text('id').primaryKey(),
    projectId: text('project_id').notNull(),
    sceneId: text('scene_id').notNull(),
    /** Задача, породившая вариант: один вариант на задачу. */
    jobId: text('job_id').notNull(),
    /** Модель, которой построен вариант. */
    modelId: text('model_id').notNull(),
    /** Режим генерации: по ключевому кадру или по тексту. */
    mode: text('mode', { enum: VIDEO_GENERATION_MODE_VALUES }).notNull(),
    /** Профиль параметров, зафиксированный в снимке задачи. */
    profile: text('profile', { enum: VIDEO_GENERATION_PROFILE_VALUES }).notNull(),
    prompt: text('prompt').notNull(),
    negativePrompt: text('negative_prompt').notNull(),
    width: integer('width').notNull(),
    height: integer('height').notNull(),
    /** Число кадров в клипе. */
    length: integer('length').notNull(),
    fps: integer('fps').notNull(),
    /** Длительность клипа, миллисекунды. */
    durationMs: integer('duration_ms').notNull(),
    seed: integer('seed').notNull(),
    steps: integer('steps').notNull(),
    cfg: real('cfg').notNull(),
    /** Решение пользователя по варианту. */
    decision: text('decision', { enum: VIDEO_VARIANT_DECISION_VALUES }).notNull(),
    /** Материал в каталоге; `null` — материал ещё не создан. */
    assetId: text('asset_id'),
    createdAt: integer('created_at').notNull(),
    updatedAt: integer('updated_at').notNull(),
  },
  (table) => [
    uniqueIndex('uq_video_variants_job').on(table.jobId),
    index('idx_video_variants_scene_created').on(table.sceneId, table.createdAt),
    index('idx_video_variants_decision').on(table.decision),
    index('idx_video_variants_model').on(table.modelId),
    foreignKey({
      columns: [table.projectId],
      foreignColumns: [projects.id],
      name: 'fk_video_variants_projects',
    })
      .onDelete('no action')
      .onUpdate('no action'),
    foreignKey({
      columns: [table.projectId, table.sceneId],
      foreignColumns: [scenes.projectId, scenes.id],
      name: 'fk_video_variants_scenes_scope',
    })
      .onDelete('no action')
      .onUpdate('no action'),
    foreignKey({
      columns: [table.jobId],
      foreignColumns: [jobs.id],
      name: 'fk_video_variants_jobs',
    })
      .onDelete('no action')
      .onUpdate('no action'),
    foreignKey({
      columns: [table.modelId],
      foreignColumns: [videoModels.id],
      name: 'fk_video_variants_video_models',
    })
      .onDelete('restrict')
      .onUpdate('no action'),
    foreignKey({
      columns: [table.assetId],
      foreignColumns: [assets.id],
      name: 'fk_video_variants_assets',
    })
      .onDelete('set null')
      .onUpdate('no action'),
    check('chk_video_variants_mode', inListCheck(table.mode, VIDEO_GENERATION_MODE_VALUES)),
    check('chk_video_variants_profile', inListCheck(table.profile, VIDEO_GENERATION_PROFILE_VALUES)),
    check('chk_video_variants_decision', inListCheck(table.decision, VIDEO_VARIANT_DECISION_VALUES)),
    check('chk_video_variants_width', positiveCheck(table.width)),
    check('chk_video_variants_height', positiveCheck(table.height)),
    check('chk_video_variants_length', positiveCheck(table.length)),
    check('chk_video_variants_fps', positiveCheck(table.fps)),
    check('chk_video_variants_duration_ms', positiveCheck(table.durationMs)),
    check('chk_video_variants_seed', nonNegativeCheck(table.seed)),
    check('chk_video_variants_steps', positiveCheck(table.steps)),
    check('chk_video_variants_cfg', rangeCheck(table.cfg, 0, 30)),
    check('chk_video_variants_updated_at', notEarlierThanCheck(table.updatedAt, table.createdAt)),
  ],
);
