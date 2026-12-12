/**
 * Персонажи и канонические материалы.
 *
 * Соответствие: `docs/DATABASE_SCHEMA.md` §4.3…§4.5.
 *
 * `canonical_assets.status` — денормализованный кэш, вычисляемый триггерами по
 * состоянию версий (ADR-029). Приложение не пишет его вручную, поэтому у entity
 * и её версий не может быть двух источников истины.
 */
import { APPROVAL_STATUS_VALUES, CANONICAL_KIND_VALUES } from '@mig-studio/shared';
import { sql } from 'drizzle-orm';
import { check, foreignKey, index, integer, sqliteTable, text, uniqueIndex } from 'drizzle-orm/sqlite-core';

import {
  inListCheck,
  jsonValidCheck,
  notEarlierThanCheck,
  positiveCheck,
  sha256LengthCheck,
  nonNegativeCheck,
} from './checks.js';

import { projects } from './project-scope.js';

/**
 * `characters` — персонаж проекта (§4.3).
 *
 * Связь с каноническим материалом хранится в `canonical_assets.character_id`,
 * поэтому удаление персонажа с каноническим материалом ограничено внешним ключом.
 */
export const characters = sqliteTable(
  'characters',
  {
    id: text('id').primaryKey(),
    projectId: text('project_id').notNull(),
    name: text('name').notNull(),
    description: text('description').notNull().default(''),
    age: text('age').notNull().default(''),
    height: text('height').notNull().default(''),
    appearanceFeatures: text('appearance_features').notNull().default(''),
    personalityFeatures: text('personality_features').notNull().default(''),
    speechStyle: text('speech_style').notNull().default(''),
    approvalStatus: text('approval_status', { enum: APPROVAL_STATUS_VALUES }).notNull(),
    additionalMetadataJson: text('additional_metadata_json').notNull(),
    createdAt: integer('created_at').notNull(),
    updatedAt: integer('updated_at').notNull(),
  },
  (table) => [
    index('idx_characters_project_status').on(table.projectId, table.approvalStatus),
    uniqueIndex('uq_characters_project_name').on(table.projectId, table.name),
    uniqueIndex('uq_characters_project_id').on(table.projectId, table.id),
    foreignKey({
      columns: [table.projectId],
      foreignColumns: [projects.id],
      name: 'fk_characters_projects',
    })
      .onDelete('cascade')
      .onUpdate('no action'),
    check('chk_characters_approval_status', inListCheck(table.approvalStatus, APPROVAL_STATUS_VALUES)),
    check(
      'chk_characters_additional_metadata_json',
      jsonValidCheck(table.additionalMetadataJson),
    ),
    check('chk_characters_updated_at', notEarlierThanCheck(table.updatedAt, table.createdAt)),
  ],
);

/**
 * `canonical_assets` — стабильная сущность канонического материала персонажа (§4.4).
 *
 * Не содержит байты файла. У каждой entity не более одной approved version.
 * `ON DELETE RESTRICT` осознанно не позволяет каскадно удалить историю канонического
 * материала вместе с проектом или персонажем.
 */
export const canonicalAssets = sqliteTable(
  'canonical_assets',
  {
    id: text('id').primaryKey(),
    projectId: text('project_id').notNull(),
    characterId: text('character_id').notNull(),
    kind: text('kind', { enum: CANONICAL_KIND_VALUES }).notNull(),
    name: text('name').notNull(),
    description: text('description').notNull().default(''),
    status: text('status', { enum: APPROVAL_STATUS_VALUES }).notNull(),
    createdAt: integer('created_at').notNull(),
    updatedAt: integer('updated_at').notNull(),
  },
  (table) => [
    uniqueIndex('uq_canonical_assets_character_kind').on(table.projectId, table.characterId, table.kind),
    uniqueIndex('uq_canonical_assets_project_id').on(table.projectId, table.id),
    index('idx_canonical_assets_project_status').on(table.projectId, table.status),
    foreignKey({
      columns: [table.projectId],
      foreignColumns: [projects.id],
      name: 'fk_canonical_assets_projects',
    })
      .onDelete('restrict')
      .onUpdate('no action'),
    foreignKey({
      columns: [table.projectId, table.characterId],
      foreignColumns: [characters.projectId, characters.id],
      name: 'fk_canonical_assets_characters_scope',
    })
      .onDelete('restrict')
      .onUpdate('no action'),
    check('chk_canonical_assets_kind', inListCheck(table.kind, CANONICAL_KIND_VALUES)),
    check('chk_canonical_assets_status', inListCheck(table.status, APPROVAL_STATUS_VALUES)),
    check('chk_canonical_assets_updated_at', notEarlierThanCheck(table.updatedAt, table.createdAt)),
  ],
);

/**
 * `character_production_profiles` — производственный профиль персонажа (§4.23).
 *
 * Профиль — устойчивая сущность: один профиль на персонажа проекта, у него
 * своя история версий. Профиль не хранит байты: части персонажа ссылаются на
 * материалы каталога `assets`, поэтому файлы остаются под управлением Asset
 * Manager, карантина и диагностики хранилища.
 */
export const characterProductionProfiles = sqliteTable(
  'character_production_profiles',
  {
    id: text('id').primaryKey(),
    projectId: text('project_id').notNull(),
    characterId: text('character_id').notNull(),
    createdAt: integer('created_at').notNull(),
    updatedAt: integer('updated_at').notNull(),
  },
  (table) => [
    uniqueIndex('uq_character_production_profiles_character').on(
      table.projectId,
      table.characterId,
    ),
    uniqueIndex('uq_character_production_profiles_project_id').on(table.projectId, table.id),
    index('idx_character_production_profiles_character').on(table.characterId),
    foreignKey({
      columns: [table.projectId],
      foreignColumns: [projects.id],
      name: 'fk_character_production_profiles_projects',
    })
      .onDelete('cascade')
      .onUpdate('no action'),
    foreignKey({
      columns: [table.projectId, table.characterId],
      foreignColumns: [characters.projectId, characters.id],
      name: 'fk_character_production_profiles_characters_scope',
    })
      .onDelete('cascade')
      .onUpdate('no action'),
    check(
      'chk_character_production_profiles_updated_at',
      notEarlierThanCheck(table.updatedAt, table.createdAt),
    ),
  ],
);

/**
 * `character_production_profile_versions` — неизменяемая история профиля (§4.24).
 *
 * Документ версии (`document_json`) описывает части, кости, позы и голос.
 * Части, риг и позы считаются по одному коду в `packages/shared/src/rig.ts`:
 * предпросмотр в браузере и будущий рендер worker'а не могут разойтись.
 *
 * Partial unique index `uq_character_profile_one_approved` — единственный
 * механизм, который делает «не более одной утверждённой версии» свойством
 * самой БД, а не дисциплиной приложения.
 */
export const characterProductionProfileVersions = sqliteTable(
  'character_production_profile_versions',
  {
    id: text('id').primaryKey(),
    profileId: text('profile_id').notNull(),
    versionNumber: integer('version_number').notNull(),
    documentJson: text('document_json').notNull(),
    status: text('status', { enum: APPROVAL_STATUS_VALUES }).notNull(),
    createdBy: text('created_by').notNull(),
    createdAt: integer('created_at').notNull(),
    submittedAt: integer('submitted_at'),
    approvedAt: integer('approved_at'),
    archivedAt: integer('archived_at'),
  },
  (table) => [
    uniqueIndex('uq_character_profile_versions_number').on(table.profileId, table.versionNumber),
    uniqueIndex('uq_character_profile_versions_profile_id').on(table.profileId, table.id),
    index('idx_character_profile_versions_status').on(table.profileId, table.status),
    uniqueIndex('uq_character_profile_one_approved')
      .on(table.profileId)
      .where(sql`${table.status} = 'approved'`),
    foreignKey({
      columns: [table.profileId],
      foreignColumns: [characterProductionProfiles.id],
      name: 'fk_character_production_profile_versions_profiles',
    })
      .onDelete('cascade')
      .onUpdate('no action'),
    check('chk_character_profile_versions_version_number', positiveCheck(table.versionNumber)),
    check('chk_character_profile_versions_status', inListCheck(table.status, APPROVAL_STATUS_VALUES)),
    check('chk_character_profile_versions_document_json', jsonValidCheck(table.documentJson)),
  ],
);

/**
 * `canonical_asset_versions` — неизменяемая история файлов канонического материала (§4.5).
 *
 * Partial unique index `uq_canonical_one_approved` — единственный механизм, который
 * делает «не более одной approved version» свойством самой БД, а не дисциплиной
 * приложения. Индекс не удаляется.
 */
export const canonicalAssetVersions = sqliteTable(
  'canonical_asset_versions',
  {
    id: text('id').primaryKey(),
    canonicalAssetId: text('canonical_asset_id').notNull(),
    versionNumber: integer('version_number').notNull(),
    originalFilename: text('original_filename').notNull(),
    storedPath: text('stored_path').notNull(),
    mimeType: text('mime_type').notNull(),
    sizeBytes: integer('size_bytes').notNull(),
    checksumSha256: text('checksum_sha256').notNull(),
    status: text('status', { enum: APPROVAL_STATUS_VALUES }).notNull(),
    replacementReason: text('replacement_reason'),
    createdBy: text('created_by').notNull(),
    createdAt: integer('created_at').notNull(),
    submittedAt: integer('submitted_at'),
    approvedAt: integer('approved_at'),
    archivedAt: integer('archived_at'),
  },
  (table) => [
    uniqueIndex('uq_canonical_version_number').on(table.canonicalAssetId, table.versionNumber),
    uniqueIndex('uq_canonical_versions_asset_id').on(table.canonicalAssetId, table.id),
    index('idx_canonical_versions_status').on(table.canonicalAssetId, table.status),
    index('idx_canonical_versions_checksum').on(table.checksumSha256),
    uniqueIndex('uq_canonical_one_approved')
      .on(table.canonicalAssetId)
      .where(sql`${table.status} = 'approved'`),
    foreignKey({
      columns: [table.canonicalAssetId],
      foreignColumns: [canonicalAssets.id],
      name: 'fk_canonical_asset_versions_canonical_assets',
    })
      .onDelete('restrict')
      .onUpdate('no action'),
    check('chk_canonical_asset_versions_version_number', positiveCheck(table.versionNumber)),
    check('chk_canonical_asset_versions_size_bytes', nonNegativeCheck(table.sizeBytes)),
    check('chk_canonical_asset_versions_checksum_sha256', sha256LengthCheck(table.checksumSha256)),
    check('chk_canonical_asset_versions_status', inListCheck(table.status, APPROVAL_STATUS_VALUES)),
  ],
);
