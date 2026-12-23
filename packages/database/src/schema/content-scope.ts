/**
 * Контентная область схемы: эпизоды, сцены, связи сцены, единый каталог
 * ассетов, локации, сценарий эпизода и строки сценария.
 *
 * Соответствие: `docs/DATABASE_SCHEMA.md` §4.6…§4.11, §4.27…§4.29.
 *
 * `project_id` в join-таблицах и в `scenes` — denormalized scope key (ADR-033):
 * он делает невозможной связь сущностей разных проектов на уровне самой БД,
 * а не только проверками сервиса.
 */
import {
  ASSET_CATEGORY_VALUES,
  APPROVAL_STATUS_VALUES,
  AUDIO_TRACK_KIND_VALUES,
  CAMERA_MOVEMENT_VALUES,
  CANONICAL_KIND_VALUES,
  EPISODE_STATUS_VALUES,
  SCENE_READINESS_STATUS_VALUES,
  SCRIPT_LINE_KIND_VALUES,
  SHOT_TYPE_VALUES,
  TIMELINE_TRANSITION_VALUES,
} from '@mig-studio/shared';
import { sql } from 'drizzle-orm';
import {
  check,
  foreignKey,
  index,
  integer,
  primaryKey,
  real,
  sqliteTable,
  text,
  uniqueIndex,
} from 'drizzle-orm/sqlite-core';

import {
  booleanCheck,
  inListCheck,
  jsonValidCheck,
  nonNegativeCheck,
  notEarlierThanCheck,
  positiveCheck,
  rangeCheck,
  sha256LengthCheck,
} from './checks.js';

import {
  canonicalAssetVersions,
  canonicalAssets,
  characterProductionProfileVersions,
  characterProductionProfiles,
  characters,
} from './character-scope.js';
import { projects } from './project-scope.js';

/**
 * `episodes` — эпизод проекта (§4.7).
 *
 * Роли профиля выдачи хранятся текстом без CHECK-ограничения: документ прямо
 * фиксирует, что набор ролей может расширяться, а ограничение выполняется
 * allowlist'ом ролей в API.
 */
export const episodes = sqliteTable(
  'episodes',
  {
    id: text('id').primaryKey(),
    projectId: text('project_id').notNull(),
    episodeNumber: integer('episode_number').notNull(),
    title: text('title').notNull(),
    description: text('description').notNull().default(''),
    status: text('status', { enum: EPISODE_STATUS_VALUES }).notNull(),
    targetDurationSeconds: integer('target_duration_seconds').notNull().default(180),
    primaryProfileRole: text('primary_profile_role').notNull().default('master'),
    secondaryProfileRole: text('secondary_profile_role').notNull().default('adapted'),
    createdAt: integer('created_at').notNull(),
    updatedAt: integer('updated_at').notNull(),
  },
  (table) => [
    uniqueIndex('uq_episodes_project_number').on(table.projectId, table.episodeNumber),
    uniqueIndex('uq_episodes_project_id').on(table.projectId, table.id),
    index('idx_episodes_project_status').on(table.projectId, table.status),
    index('idx_episodes_updated_at').on(table.updatedAt),
    foreignKey({
      columns: [table.projectId],
      foreignColumns: [projects.id],
      name: 'fk_episodes_projects',
    })
      .onDelete('cascade')
      .onUpdate('no action'),
    check('chk_episodes_episode_number', positiveCheck(table.episodeNumber)),
    check('chk_episodes_status', inListCheck(table.status, EPISODE_STATUS_VALUES)),
    check('chk_episodes_target_duration_seconds', positiveCheck(table.targetDurationSeconds)),
    check('chk_episodes_updated_at', notEarlierThanCheck(table.updatedAt, table.createdAt)),
  ],
);

/**
 * `assets` — единый каталог обычных и канонических материалов (§4.6).
 *
 * Для обычного ассета `is_canonical = 0`, `canonical_version_id = NULL`.
 * Каноническая версия представлена в каталоге projection-строкой, но authoritative
 * path/checksum/status остаются в `canonical_asset_versions`.
 */
export const assets = sqliteTable(
  'assets',
  {
    id: text('id').primaryKey(),
    projectId: text('project_id').notNull(),
    episodeId: text('episode_id'),
    canonicalVersionId: text('canonical_version_id'),
    name: text('name').notNull(),
    category: text('category', { enum: ASSET_CATEGORY_VALUES }).notNull(),
    description: text('description').notNull().default(''),
    storedPath: text('stored_path').notNull(),
    mimeType: text('mime_type').notNull(),
    sizeBytes: integer('size_bytes').notNull(),
    checksumSha256: text('checksum_sha256').notNull(),
    status: text('status', { enum: APPROVAL_STATUS_VALUES }).notNull(),
    isCanonical: integer('is_canonical').notNull(),
    metadataJson: text('metadata_json').notNull(),
    createdAt: integer('created_at').notNull(),
    updatedAt: integer('updated_at').notNull(),
  },
  (table) => [
    uniqueIndex('uq_assets_project_checksum').on(table.projectId, table.checksumSha256),
    uniqueIndex('uq_assets_project_id').on(table.projectId, table.id),
    index('idx_assets_project_category_status').on(table.projectId, table.category, table.status),
    index('idx_assets_episode').on(table.episodeId),
    index('idx_assets_checksum').on(table.checksumSha256),
    index('idx_assets_name').on(table.name),
    foreignKey({
      columns: [table.projectId],
      foreignColumns: [projects.id],
      name: 'fk_assets_projects',
    })
      .onDelete('cascade')
      .onUpdate('no action'),
    foreignKey({
      columns: [table.projectId, table.episodeId],
      foreignColumns: [episodes.projectId, episodes.id],
      name: 'fk_assets_episodes_scope',
    })
      .onDelete('no action')
      .onUpdate('no action'),
    foreignKey({
      columns: [table.canonicalVersionId],
      foreignColumns: [canonicalAssetVersions.id],
      name: 'fk_assets_canonical_asset_versions',
    })
      .onDelete('restrict')
      .onUpdate('no action'),
    check('chk_assets_category', inListCheck(table.category, ASSET_CATEGORY_VALUES)),
    check('chk_assets_size_bytes', nonNegativeCheck(table.sizeBytes)),
    check('chk_assets_checksum_sha256', sha256LengthCheck(table.checksumSha256)),
    check('chk_assets_status', inListCheck(table.status, APPROVAL_STATUS_VALUES)),
    check('chk_assets_is_canonical', booleanCheck(table.isCanonical)),
    check(
      'chk_assets_canonical_linkage',
      sql`(${table.isCanonical} = 0 and ${table.canonicalVersionId} is null) or (${table.isCanonical} = 1 and ${table.canonicalVersionId} is not null)`,
    ),
    check('chk_assets_metadata_json', jsonValidCheck(table.metadataJson)),
    check('chk_assets_updated_at', notEarlierThanCheck(table.updatedAt, table.createdAt)),
  ],
);

/**
 * `locations` — каталог локаций проекта (§4.27).
 *
 * Локация — переиспользуемое место действия: «комната Геры» из первого
 * эпизода и из второго — одна и та же строка. Фон локации — ассет категории
 * `backgrounds`, поэтому ссылка на него хранится composite-foreign key'ом и
 * не может указать на материал другого проекта.
 *
 * Удаления нет: локация архивируется, чтобы история сцен сохраняла место
 * действия.
 */
export const locations = sqliteTable(
  'locations',
  {
    id: text('id').primaryKey(),
    projectId: text('project_id').notNull(),
    name: text('name').notNull(),
    description: text('description').notNull().default(''),
    /** Ассет категории `backgrounds`: плашка локации. */
    backgroundAssetId: text('background_asset_id'),
    status: text('status', { enum: APPROVAL_STATUS_VALUES }).notNull(),
    createdAt: integer('created_at').notNull(),
    updatedAt: integer('updated_at').notNull(),
  },
  (table) => [
    uniqueIndex('uq_locations_project_id').on(table.projectId, table.id),
    uniqueIndex('uq_locations_active_name')
      .on(table.projectId, table.name)
      .where(sql`${table.status} != 'archived'`),
    index('idx_locations_project_status').on(table.projectId, table.status),
    foreignKey({
      columns: [table.projectId],
      foreignColumns: [projects.id],
      name: 'fk_locations_projects',
    })
      .onDelete('cascade')
      .onUpdate('no action'),
    foreignKey({
      columns: [table.projectId, table.backgroundAssetId],
      foreignColumns: [assets.projectId, assets.id],
      name: 'fk_locations_assets_scope',
    })
      .onDelete('no action')
      .onUpdate('no action'),
    check('chk_locations_status', inListCheck(table.status, APPROVAL_STATUS_VALUES)),
    check('chk_locations_updated_at', notEarlierThanCheck(table.updatedAt, table.createdAt)),
  ],
);

/**
 * `episode_scripts` — сценарий (ревизия) эпизода (§4.28).
 *
 * Сценарий — текстовый слой производства: логлайн, синопсис и строки сценария
 * в сценах эпизода. Lifecycle тот же, что у канонических версий и клипа:
 * `draft → pending_approval → approved → archived`.
 *
 * Partial unique index `uq_episode_scripts_active` не даёт завести два
 * неархивированных сценария эпизода, а `uq_episode_scripts_approved` —
 * два утверждённых.
 */
export const episodeScripts = sqliteTable(
  'episode_scripts',
  {
    id: text('id').primaryKey(),
    projectId: text('project_id').notNull(),
    episodeId: text('episode_id').notNull(),
    title: text('title').notNull(),
    logline: text('logline').notNull().default(''),
    synopsis: text('synopsis').notNull().default(''),
    status: text('status', { enum: APPROVAL_STATUS_VALUES }).notNull(),
    createdAt: integer('created_at').notNull(),
    updatedAt: integer('updated_at').notNull(),
    submittedAt: integer('submitted_at'),
    approvedAt: integer('approved_at'),
    archivedAt: integer('archived_at'),
  },
  (table) => [
    uniqueIndex('uq_episode_scripts_project_id').on(table.projectId, table.id),
    uniqueIndex('uq_episode_scripts_active')
      .on(table.episodeId)
      .where(sql`${table.status} in ('draft', 'pending_approval')`),
    uniqueIndex('uq_episode_scripts_approved')
      .on(table.episodeId)
      .where(sql`${table.status} = 'approved'`),
    index('idx_episode_scripts_project_status').on(table.projectId, table.status),
    foreignKey({
      columns: [table.projectId, table.episodeId],
      foreignColumns: [episodes.projectId, episodes.id],
      name: 'fk_episode_scripts_episodes_scope',
    })
      .onDelete('cascade')
      .onUpdate('no action'),
    check('chk_episode_scripts_status', inListCheck(table.status, APPROVAL_STATUS_VALUES)),
    check('chk_episode_scripts_updated_at', notEarlierThanCheck(table.updatedAt, table.createdAt)),
  ],
);

/**
 * `scenes` — сцена эпизода (§4.8).
 *
 * Список персонажей и ассетов не хранится JSON: для него используются join-таблицы.
 */
export const scenes = sqliteTable(
  'scenes',
  {
    id: text('id').primaryKey(),
    projectId: text('project_id').notNull(),
    episodeId: text('episode_id').notNull(),
    sortOrder: integer('sort_order').notNull(),
    title: text('title').notNull(),
    description: text('description').notNull().default(''),
    durationSeconds: integer('duration_seconds').notNull(),
    scriptText: text('script_text').notNull().default(''),
    readinessStatus: text('readiness_status', { enum: SCENE_READINESS_STATUS_VALUES }).notNull(),
    notes: text('notes').notNull().default(''),
    metadataJson: text('metadata_json').notNull(),
    /** Сценарий (ревизия), которому принадлежит сцена. */
    scriptId: text('script_id'),
    /** Slug line кадра: «ИНТ. КОМНАТА — ДЕНЬ». */
    heading: text('heading'),
    /** Локация, в которой снимается кадр. */
    locationId: text('location_id'),
    /** Тип кадра. */
    shotType: text('shot_type', { enum: SHOT_TYPE_VALUES }),
    /** Движение камеры. */
    cameraMovement: text('camera_movement', { enum: CAMERA_MOVEMENT_VALUES }),
    createdAt: integer('created_at').notNull(),
    updatedAt: integer('updated_at').notNull(),
    /** Версия композиции в metadata_json для оптимистичной блокировки. */
    compositionVersion: integer('composition_version').notNull().default(1),
  },
  (table) => [
    uniqueIndex('uq_scenes_episode_order').on(table.episodeId, table.sortOrder),
    uniqueIndex('uq_scenes_project_id').on(table.projectId, table.id),
    index('idx_scenes_episode_readiness').on(table.episodeId, table.readinessStatus),
    index('idx_scenes_script').on(table.scriptId),
    index('idx_scenes_location').on(table.locationId),
    foreignKey({
      columns: [table.projectId, table.episodeId],
      foreignColumns: [episodes.projectId, episodes.id],
      name: 'fk_scenes_episodes_scope',
    })
      .onDelete('cascade')
      .onUpdate('no action'),
    foreignKey({
      columns: [table.episodeId],
      foreignColumns: [episodes.id],
      name: 'fk_scenes_episodes',
    })
      .onDelete('cascade')
      .onUpdate('no action'),
    foreignKey({
      columns: [table.projectId, table.scriptId],
      foreignColumns: [episodeScripts.projectId, episodeScripts.id],
      name: 'fk_scenes_episode_scripts_scope',
    })
      .onDelete('no action')
      .onUpdate('no action'),
    foreignKey({
      columns: [table.projectId, table.locationId],
      foreignColumns: [locations.projectId, locations.id],
      name: 'fk_scenes_locations_scope',
    })
      .onDelete('no action')
      .onUpdate('no action'),
    check('chk_scenes_sort_order', nonNegativeCheck(table.sortOrder)),
    check('chk_scenes_duration_seconds', positiveCheck(table.durationSeconds)),
    check(
      'chk_scenes_readiness_status',
      inListCheck(table.readinessStatus, SCENE_READINESS_STATUS_VALUES),
    ),
    check('chk_scenes_shot_type', inListCheck(table.shotType, SHOT_TYPE_VALUES)),
    check(
      'chk_scenes_camera_movement',
      inListCheck(table.cameraMovement, CAMERA_MOVEMENT_VALUES),
    ),
    check('chk_scenes_metadata_json', jsonValidCheck(table.metadataJson)),
    check('chk_scenes_updated_at', notEarlierThanCheck(table.updatedAt, table.createdAt)),
  ],
);

/**
 * `scene_characters` — персонажи, участвующие в сцене (§4.9).
 *
 * Связь персонажа со сценой не может пересечь границу проектов: composite FK
 * на `scenes` фиксирует проект сцены, composite FK на `characters` требует,
 * чтобы персонаж принадлежал тому же проекту.
 *
 * Два внешних ключа на `scenes` — не дублирование: составной
 * (`project_id`, `scene_id`) проверяет границу проекта, простой (`scene_id`)
 * даёт каскадное удаление связей вместе со сценой. Составной ключ проверяет
 * ссылку, простой — жизненный цикл строки (ADR-033, ADR-039).
 */
export const sceneCharacters = sqliteTable(
  'scene_characters',
  {
    projectId: text('project_id').notNull(),
    sceneId: text('scene_id').notNull(),
    characterId: text('character_id').notNull(),
    createdAt: integer('created_at').notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.sceneId, table.characterId] }),
    index('idx_scene_characters_character').on(table.characterId),
    uniqueIndex('uq_scene_characters_project_scene_character').on(
      table.projectId,
      table.sceneId,
      table.characterId,
    ),
    // Граница проекта: строка связи принадлежит проекту своей сцены.
    foreignKey({
      columns: [table.projectId, table.sceneId],
      foreignColumns: [scenes.projectId, scenes.id],
      name: 'fk_scene_characters_scenes_scope',
    })
      .onDelete('cascade')
      .onUpdate('no action'),
    // Каскад: удаление сцены уносит её связи с персонажами.
    foreignKey({
      columns: [table.sceneId],
      foreignColumns: [scenes.id],
      name: 'fk_scene_characters_scenes',
    })
      .onDelete('cascade')
      .onUpdate('no action'),
    foreignKey({
      columns: [table.projectId, table.characterId],
      foreignColumns: [characters.projectId, characters.id],
      name: 'fk_scene_characters_characters_scope',
    })
      .onDelete('restrict')
      .onUpdate('no action'),
  ],
);

/**
 * `scene_assets` — ассеты, используемые сценой (§4.10).
 *
 * `ON DELETE RESTRICT` не позволяет удалить ассет, пока он связан со сценой.
 *
 * Два внешних ключа на `scenes` — не дублирование: составной
 * (`project_id`, `scene_id`) проверяет границу проекта, простой (`scene_id`)
 * даёт каскадное удаление связей вместе со сценой (ADR-033, ADR-039).
 */
export const sceneAssets = sqliteTable(
  'scene_assets',
  {
    projectId: text('project_id').notNull(),
    sceneId: text('scene_id').notNull(),
    assetId: text('asset_id').notNull(),
    purpose: text('purpose'),
    createdAt: integer('created_at').notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.sceneId, table.assetId] }),
    index('idx_scene_assets_asset').on(table.assetId),
    // Граница проекта: строка связи принадлежит проекту своей сцены.
    foreignKey({
      columns: [table.projectId, table.sceneId],
      foreignColumns: [scenes.projectId, scenes.id],
      name: 'fk_scene_assets_scenes_scope',
    })
      .onDelete('cascade')
      .onUpdate('no action'),
    // Каскад: удаление сцены уносит её связи с ассетами.
    foreignKey({
      columns: [table.sceneId],
      foreignColumns: [scenes.id],
      name: 'fk_scene_assets_scenes',
    })
      .onDelete('cascade')
      .onUpdate('no action'),
    foreignKey({
      columns: [table.projectId, table.assetId],
      foreignColumns: [assets.projectId, assets.id],
      name: 'fk_scene_assets_assets_scope',
    })
      .onDelete('restrict')
      .onUpdate('no action'),
  ],
);

/**
 * `scene_canonical_references` — детерминированная фиксация точной canonical version,
 * используемой персонажем в сцене (§4.11).
 *
 * Цепочка ограничений покрывает все четыре возможных пересечения границ проектов:
 * персонаж чужого проекта, canonical asset чужого проекта, version чужого canonical
 * asset и character, не привязанный к сцене.
 */
export const sceneCanonicalReferences = sqliteTable(
  'scene_canonical_references',
  {
    projectId: text('project_id').notNull(),
    sceneId: text('scene_id').notNull(),
    characterId: text('character_id').notNull(),
    canonicalAssetId: text('canonical_asset_id').notNull(),
    versionId: text('version_id').notNull(),
    role: text('role', { enum: CANONICAL_KIND_VALUES }).notNull(),
    createdAt: integer('created_at').notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.sceneId, table.characterId, table.role] }),
    uniqueIndex('uq_scene_canonical_references_scene_version').on(table.sceneId, table.versionId),
    foreignKey({
      columns: [table.projectId, table.sceneId, table.characterId],
      foreignColumns: [sceneCharacters.projectId, sceneCharacters.sceneId, sceneCharacters.characterId],
      name: 'fk_scene_canonical_references_scene_characters_scope',
    })
      .onDelete('cascade')
      .onUpdate('no action'),
    foreignKey({
      columns: [table.sceneId],
      foreignColumns: [scenes.id],
      name: 'fk_scene_canonical_references_scenes',
    })
      .onDelete('cascade')
      .onUpdate('no action'),
    foreignKey({
      columns: [table.projectId, table.characterId],
      foreignColumns: [characters.projectId, characters.id],
      name: 'fk_scene_canonical_references_characters_scope',
    })
      .onDelete('restrict')
      .onUpdate('no action'),
    foreignKey({
      columns: [table.projectId, table.canonicalAssetId],
      foreignColumns: [canonicalAssets.projectId, canonicalAssets.id],
      name: 'fk_scene_canonical_references_canonical_assets_scope',
    })
      .onDelete('restrict')
      .onUpdate('no action'),
    foreignKey({
      columns: [table.canonicalAssetId, table.versionId],
      foreignColumns: [canonicalAssetVersions.canonicalAssetId, canonicalAssetVersions.id],
      name: 'fk_scene_canonical_references_canonical_asset_versions_scope',
    })
      .onDelete('restrict')
      .onUpdate('no action'),
    check('chk_scene_canonical_references_role', inListCheck(table.role, CANONICAL_KIND_VALUES)),
  ],
);

/**
 * `scene_character_profile_references` — привязка персонажа сцены к утверждённой
 * версии производственного профиля (§4.25).
 * Сцена помнит, какую версию профиля утвердили: новая утверждённая версия не
 * меняет уже собранную сцену молча. Механизм повторяет
 * `scene_canonical_references`, но привязывает персонажа к целому
 * производственному профилю, а не к картинке.
 */
export const sceneCharacterProfileReferences = sqliteTable(
  'scene_character_profile_references',
  {
    projectId: text('project_id').notNull(),
    sceneId: text('scene_id').notNull(),
    characterId: text('character_id').notNull(),
    profileId: text('profile_id').notNull(),
    versionId: text('version_id').notNull(),
    createdAt: integer('created_at').notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.sceneId, table.characterId] }),
    uniqueIndex('uq_scene_character_profile_references_version').on(table.sceneId, table.versionId),
    foreignKey({
      columns: [table.projectId, table.sceneId, table.characterId],
      foreignColumns: [sceneCharacters.projectId, sceneCharacters.sceneId, sceneCharacters.characterId],
      name: 'fk_scene_character_profile_references_scene_characters_scope',
    })
      .onDelete('cascade')
      .onUpdate('no action'),
    foreignKey({
      columns: [table.sceneId],
      foreignColumns: [scenes.id],
      name: 'fk_scene_character_profile_references_scenes',
    })
      .onDelete('cascade')
      .onUpdate('no action'),
    foreignKey({
      columns: [table.projectId, table.characterId],
      foreignColumns: [characters.projectId, characters.id],
      name: 'fk_scene_character_profile_references_characters_scope',
    })
      .onDelete('restrict')
      .onUpdate('no action'),
    foreignKey({
      columns: [table.projectId, table.profileId],
      foreignColumns: [characterProductionProfiles.projectId, characterProductionProfiles.id],
      name: 'fk_scene_character_profile_references_profiles_scope',
    })
      .onDelete('restrict')
      .onUpdate('no action'),
    foreignKey({
      columns: [table.profileId, table.versionId],
      foreignColumns: [
        characterProductionProfileVersions.profileId,
        characterProductionProfileVersions.id,
      ],
      name: 'fk_scene_character_profile_references_versions_scope',
    })
      .onDelete('restrict')
      .onUpdate('no action'),
  ],
);

/**
 * `episode_transitions` — переходы монтажа между кадрами (§4.30).
 *
 * Переход принадлежит кадру, **после** которого он идёт: наложение конца
 * кадра на начало следующего. Отсутствие строки означает обычную склейку —
 * отдельного типа `cut` в перечне нет.
 *
 * Граница проектов обеспечивается composite-foreign key'ом на `scenes`: переход
 * не может описать стык в чужом проекте, а удаление сцены уносит её переход.
 */
export const episodeTransitions = sqliteTable(
  'episode_transitions',
  {
    id: text('id').primaryKey(),
    projectId: text('project_id').notNull(),
    /** Кадр, после которого идёт переход. */
    sceneId: text('scene_id').notNull(),
    type: text('type', { enum: TIMELINE_TRANSITION_VALUES }).notNull(),
    /** Длительность перехода, миллисекунды. */
    durationMs: integer('duration_ms').notNull(),
    createdAt: integer('created_at').notNull(),
    updatedAt: integer('updated_at').notNull(),
  },
  (table) => [
    uniqueIndex('uq_episode_transitions_project_id').on(table.projectId, table.id),
    uniqueIndex('uq_episode_transitions_scene').on(table.sceneId),
    index('idx_episode_transitions_scene').on(table.sceneId),
    foreignKey({
      columns: [table.projectId, table.sceneId],
      foreignColumns: [scenes.projectId, scenes.id],
      name: 'fk_episode_transitions_scenes_scope',
    })
      .onDelete('cascade')
      .onUpdate('no action'),
    check('chk_episode_transitions_type', inListCheck(table.type, TIMELINE_TRANSITION_VALUES)),
    check('chk_episode_transitions_duration_ms', positiveCheck(table.durationMs)),
    check(
      'chk_episode_transitions_updated_at',
      notEarlierThanCheck(table.updatedAt, table.createdAt),
    ),
  ],
);

/**
 * `episode_audio_tracks` — аудиодорожки эпизода (§4.31).
 *
 * Дорожка — часть монтажа: музыка и звуковые эффекты лежат поверх речи сцен.
 * Длительность дорожки не хранится: она принадлежит ассету и читается из
 * измеренной длительности файла, поэтому второго источника правды о длине
 * аудио не появляется.
 *
 * Composite-foreign key на `assets` не даёт дорожке сослаться на чужой проект
 * и запрещает удаление используемого ассета молча.
 */
export const episodeAudioTracks = sqliteTable(
  'episode_audio_tracks',
  {
    id: text('id').primaryKey(),
    projectId: text('project_id').notNull(),
    episodeId: text('episode_id').notNull(),
    name: text('name').notNull(),
    kind: text('kind', { enum: AUDIO_TRACK_KIND_VALUES }).notNull(),
    /** Ассет категории `audio`, `music` или `sound_effects`. */
    assetId: text('asset_id').notNull(),
    /** Точка входа дорожки в эпизод, миллисекунды. */
    startMs: integer('start_ms').notNull().default(0),
    /** Громкость дорожки, доля от 0 до 1. */
    volume: real('volume').notNull().default(0.5),
    muted: integer('muted').notNull().default(0),
    createdAt: integer('created_at').notNull(),
    updatedAt: integer('updated_at').notNull(),
  },
  (table) => [
    uniqueIndex('uq_episode_audio_tracks_project_id').on(table.projectId, table.id),
    index('idx_episode_audio_tracks_episode').on(table.episodeId),
    index('idx_episode_audio_tracks_asset').on(table.assetId),
    foreignKey({
      columns: [table.projectId, table.episodeId],
      foreignColumns: [episodes.projectId, episodes.id],
      name: 'fk_episode_audio_tracks_episodes_scope',
    })
      .onDelete('cascade')
      .onUpdate('no action'),
    foreignKey({
      columns: [table.projectId, table.assetId],
      foreignColumns: [assets.projectId, assets.id],
      name: 'fk_episode_audio_tracks_assets_scope',
    })
      .onDelete('no action')
      .onUpdate('no action'),
    check('chk_episode_audio_tracks_kind', inListCheck(table.kind, AUDIO_TRACK_KIND_VALUES)),
    check('chk_episode_audio_tracks_start_ms', nonNegativeCheck(table.startMs)),
    check('chk_episode_audio_tracks_volume', rangeCheck(table.volume, 0, 1)),
    check('chk_episode_audio_tracks_muted', booleanCheck(table.muted)),
    check(
      'chk_episode_audio_tracks_updated_at',
      notEarlierThanCheck(table.updatedAt, table.createdAt),
    ),
  ],
);

/**
 * `script_lines` — строки сценария внутри сцены (§4.29).
 *
 * Строка — либо описание действия (`action`), либо реплика персонажа
 * (`dialogue`). Реплика всегда принадлежит персонажу сцены, поэтому ссылка на
 * персонажа объявлена composite-foreign key'ом: строка не может сослаться на
 * персонажа чужого проекта.
 *
 * Порядок строк непрерывный и задаётся `sort_order`; уникальный индекс
 * `uq_script_lines_scene_order` не допускает двух строк с одной позицией.
 */
export const scriptLines = sqliteTable(
  'script_lines',
  {
    id: text('id').primaryKey(),
    projectId: text('project_id').notNull(),
    sceneId: text('scene_id').notNull(),
    sortOrder: integer('sort_order').notNull(),
    kind: text('kind', { enum: SCRIPT_LINE_KIND_VALUES }).notNull(),
    /** Персонаж реплики; для `action` — `null`. */
    characterId: text('character_id'),
    text: text('text').notNull(),
    createdAt: integer('created_at').notNull(),
    updatedAt: integer('updated_at').notNull(),
  },
  (table) => [
    uniqueIndex('uq_script_lines_scene_order').on(table.sceneId, table.sortOrder),
    index('idx_script_lines_scene').on(table.sceneId),
    index('idx_script_lines_character').on(table.characterId),
    foreignKey({
      columns: [table.projectId, table.sceneId],
      foreignColumns: [scenes.projectId, scenes.id],
      name: 'fk_script_lines_scenes_scope',
    })
      .onDelete('cascade')
      .onUpdate('no action'),
    foreignKey({
      columns: [table.projectId, table.characterId],
      foreignColumns: [characters.projectId, characters.id],
      name: 'fk_script_lines_characters_scope',
    })
      .onDelete('no action')
      .onUpdate('no action'),
    check('chk_script_lines_kind', inListCheck(table.kind, SCRIPT_LINE_KIND_VALUES)),
    check('chk_script_lines_sort_order', nonNegativeCheck(table.sortOrder)),
    check('chk_script_lines_updated_at', notEarlierThanCheck(table.updatedAt, table.createdAt)),
  ],
);
