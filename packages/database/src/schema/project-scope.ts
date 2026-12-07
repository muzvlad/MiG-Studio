/**
 * Проектная область схемы: проекты, Bible, технические настройки производства,
 * профили выдачи, глобальные настройки, реестр интеграций и журнал действий.
 *
 * Соответствие: `docs/DATABASE_SCHEMA.md` §4.1, §4.2, §4.14…§4.17, §4.19.
 *
 * Порядок таблиц внутри модуля и порядок внешних ключей соответствуют графу
 * зависимостей `docs/IMPLEMENTATION_PLAN.md` §9.2: циклов между модулями нет.
 */
import {
  AUDIT_ENTITY_TYPE_VALUES,
  INTEGRATION_KIND_VALUES,
  INTEGRATION_STATUS_VALUES,
  MASTER_ASPECT_RATIO_VALUES,
  OUTPUT_PROFILE_ASPECT_RATIO_VALUES,
  OUTPUT_PROFILE_CODEC_VALUES,
  OUTPUT_PROFILE_CONTAINER_VALUES,
  OUTPUT_PROFILE_ROLE_VALUES,
  OUTPUT_PROFILE_STATUS_VALUES,
  PROJECT_STATUS_VALUES,
} from '@mig-studio/shared';
import { sql } from 'drizzle-orm';
import { check, foreignKey, index, integer, sqliteTable, text, uniqueIndex } from 'drizzle-orm/sqlite-core';

import {
  atLeastCheck,
  bitrateFormatCheck,
  inListCheck,
  jsonValidCheck,
  notEarlierThanCheck,
  positiveCheck,
  positiveEvenCheck,
} from './checks.js';

/**
 * `projects` — корень владения данными мультпроекта (§4.1).
 *
 * Физическое удаление проекта в Foundation не реализуется: archive сохраняет
 * всю историю, включая канонические материалы.
 */
export const projects = sqliteTable(
  'projects',
  {
    id: text('id').primaryKey(),
    name: text('name').notNull(),
    description: text('description').notNull().default(''),
    status: text('status', { enum: PROJECT_STATUS_VALUES }).notNull(),
    createdAt: integer('created_at').notNull(),
    updatedAt: integer('updated_at').notNull(),
  },
  (table) => [
    index('idx_projects_updated_at').on(table.updatedAt),
    index('idx_projects_status').on(table.status),
    check('chk_projects_status', inListCheck(table.status, PROJECT_STATUS_VALUES)),
    check('chk_projects_updated_at', notEarlierThanCheck(table.updatedAt, table.createdAt)),
  ],
);

/**
 * `project_bible` — редактируемая Bible проекта, одна строка на проект (§4.2).
 *
 * Содержит только творческие разделы: техническая конфигурация производства
 * живёт в `production_settings` (ADR-022), выходные форматы — в `output_profiles`.
 */
export const projectBible = sqliteTable(
  'project_bible',
  {
    id: text('id').primaryKey(),
    projectId: text('project_id').notNull(),
    visualStyleJson: text('visual_style_json').notNull(),
    scriptRulesJson: text('script_rules_json').notNull(),
    metadataJson: text('metadata_json').notNull(),
    createdAt: integer('created_at').notNull(),
    updatedAt: integer('updated_at').notNull(),
  },
  (table) => [
    uniqueIndex('uq_project_bible_project').on(table.projectId),
    foreignKey({
      columns: [table.projectId],
      foreignColumns: [projects.id],
      name: 'fk_project_bible_projects',
    })
      .onDelete('cascade')
      .onUpdate('no action'),
    check('chk_project_bible_visual_style_json', jsonValidCheck(table.visualStyleJson)),
    check('chk_project_bible_script_rules_json', jsonValidCheck(table.scriptRulesJson)),
    check('chk_project_bible_metadata_json', jsonValidCheck(table.metadataJson)),
    check('chk_project_bible_updated_at', notEarlierThanCheck(table.updatedAt, table.createdAt)),
  ],
);

/**
 * `production_settings` — техническая конфигурация производства проекта (§4.17).
 *
 * Master-холст в Foundation закреплён на `1920×1080`, `16:9` (ADR-044). Неизменность
 * master-формата контролирует сервисный слой (`409 MASTER_FORMAT_IMMUTABLE`),
 * поэтому CHECK-ограничение фиксирует только форму значения, а не сам растр.
 */
export const productionSettings = sqliteTable(
  'production_settings',
  {
    id: text('id').primaryKey(),
    projectId: text('project_id').notNull(),
    fps: integer('fps').notNull().default(24),
    masterWidth: integer('master_width').notNull(),
    masterHeight: integer('master_height').notNull(),
    masterAspectRatio: text('master_aspect_ratio', { enum: MASTER_ASPECT_RATIO_VALUES })
      .notNull()
      .default('16:9'),
    renderSettingsJson: text('render_settings_json').notNull(),
    exportSettingsJson: text('export_settings_json').notNull(),
    productionSettingsJson: text('production_settings_json').notNull(),
    createdAt: integer('created_at').notNull(),
    updatedAt: integer('updated_at').notNull(),
  },
  (table) => [
    uniqueIndex('uq_production_settings_project').on(table.projectId),
    foreignKey({
      columns: [table.projectId],
      foreignColumns: [projects.id],
      name: 'fk_production_settings_projects',
    })
      .onDelete('cascade')
      .onUpdate('no action'),
    check('chk_production_settings_fps', positiveCheck(table.fps)),
    check('chk_production_settings_master_width', positiveEvenCheck(table.masterWidth)),
    check('chk_production_settings_master_height', positiveEvenCheck(table.masterHeight)),
    check(
      'chk_production_settings_master_aspect_ratio',
      inListCheck(table.masterAspectRatio, MASTER_ASPECT_RATIO_VALUES),
    ),
    check('chk_production_settings_render_settings_json', jsonValidCheck(table.renderSettingsJson)),
    check('chk_production_settings_export_settings_json', jsonValidCheck(table.exportSettingsJson)),
    check(
      'chk_production_settings_production_settings_json',
      jsonValidCheck(table.productionSettingsJson),
    ),
    check(
      'chk_production_settings_updated_at',
      notEarlierThanCheck(table.updatedAt, table.createdAt),
    ),
  ],
);

/**
 * `output_profiles` — производственные форматы выдачи проекта (§4.19).
 *
 * Partial unique index по роли гарантирует, что в проекте не может быть двух
 * активных профилей одной роли: это подтверждает «один master и одна адаптация»
 * без отдельной таблицы глобальных шаблонов (ADR-032, ADR-044).
 */
export const outputProfiles = sqliteTable(
  'output_profiles',
  {
    id: text('id').primaryKey(),
    projectId: text('project_id').notNull(),
    role: text('role', { enum: OUTPUT_PROFILE_ROLE_VALUES }).notNull(),
    name: text('name').notNull(),
    aspectRatio: text('aspect_ratio', { enum: OUTPUT_PROFILE_ASPECT_RATIO_VALUES }).notNull(),
    width: integer('width').notNull(),
    height: integer('height').notNull(),
    exportContainer: text('export_container', { enum: OUTPUT_PROFILE_CONTAINER_VALUES }).notNull(),
    codec: text('codec', { enum: OUTPUT_PROFILE_CODEC_VALUES }).notNull(),
    bitrate: text('bitrate').notNull(),
    subtitleSettingsJson: text('subtitle_settings_json').notNull(),
    reframePolicyJson: text('reframe_policy_json').notNull(),
    revision: integer('revision').notNull(),
    status: text('status', { enum: OUTPUT_PROFILE_STATUS_VALUES }).notNull(),
    createdAt: integer('created_at').notNull(),
    updatedAt: integer('updated_at').notNull(),
  },
  (table) => [
    uniqueIndex('uq_output_profiles_project_role')
      .on(table.projectId, table.role)
      .where(sql`${table.status} = 'active'`),
    uniqueIndex('uq_output_profiles_project_name')
      .on(table.projectId, table.name)
      .where(sql`${table.status} = 'active'`),
    index('idx_output_profiles_project_status').on(table.projectId, table.status),
    foreignKey({
      columns: [table.projectId],
      foreignColumns: [projects.id],
      name: 'fk_output_profiles_projects',
    })
      .onDelete('cascade')
      .onUpdate('no action'),
    check('chk_output_profiles_role', inListCheck(table.role, OUTPUT_PROFILE_ROLE_VALUES)),
    check(
      'chk_output_profiles_aspect_ratio',
      inListCheck(table.aspectRatio, OUTPUT_PROFILE_ASPECT_RATIO_VALUES),
    ),
    check(
      'chk_output_profiles_role_aspect_ratio',
      sql`(${table.role} = 'master' and ${table.aspectRatio} = '16:9') or (${table.role} = 'adapted' and ${table.aspectRatio} = '9:16')`,
    ),
    check('chk_output_profiles_width', positiveEvenCheck(table.width)),
    check('chk_output_profiles_height', positiveEvenCheck(table.height)),
    check(
      'chk_output_profiles_export_container',
      inListCheck(table.exportContainer, OUTPUT_PROFILE_CONTAINER_VALUES),
    ),
    check('chk_output_profiles_codec', inListCheck(table.codec, OUTPUT_PROFILE_CODEC_VALUES)),
    check('chk_output_profiles_bitrate', bitrateFormatCheck(table.bitrate)),
    check('chk_output_profiles_subtitle_settings_json', jsonValidCheck(table.subtitleSettingsJson)),
    check('chk_output_profiles_reframe_policy_json', jsonValidCheck(table.reframePolicyJson)),
    check('chk_output_profiles_revision', atLeastCheck(table.revision, 1)),
    check('chk_output_profiles_status', inListCheck(table.status, OUTPUT_PROFILE_STATUS_VALUES)),
    check('chk_output_profiles_updated_at', notEarlierThanCheck(table.updatedAt, table.createdAt)),
  ],
);

/**
 * `app_settings` — глобальные локальные настройки приложения (§4.16).
 *
 * Credentials и API-ключи в эту таблицу не записываются.
 */
export const appSettings = sqliteTable(
  'app_settings',
  {
    key: text('key').primaryKey(),
    valueJson: text('value_json').notNull(),
    updatedAt: integer('updated_at').notNull(),
  },
  (table) => [check('chk_app_settings_value_json', jsonValidCheck(table.valueJson))],
);

/**
 * `integrations` — состояние доступности внешних инструментов (§4.14).
 *
 * Путь к executable здесь не хранится: он задаётся пользователем в
 * `app_settings.tool_paths`. Секреты не хранятся.
 */
export const integrations = sqliteTable(
  'integrations',
  {
    id: text('id').primaryKey(),
    key: text('key').notNull(),
    displayName: text('display_name').notNull(),
    kind: text('kind', { enum: INTEGRATION_KIND_VALUES }).notNull(),
    status: text('status', { enum: INTEGRATION_STATUS_VALUES }).notNull(),
    version: text('version'),
    lastCheckedAt: integer('last_checked_at'),
    detailsJson: text('details_json').notNull(),
    createdAt: integer('created_at').notNull(),
    updatedAt: integer('updated_at').notNull(),
  },
  (table) => [
    uniqueIndex('uq_integrations_key').on(table.key),
    check('chk_integrations_kind', inListCheck(table.kind, INTEGRATION_KIND_VALUES)),
    check('chk_integrations_status', inListCheck(table.status, INTEGRATION_STATUS_VALUES)),
    check('chk_integrations_details_json', jsonValidCheck(table.detailsJson)),
    check('chk_integrations_updated_at', notEarlierThanCheck(table.updatedAt, table.createdAt)),
  ],
);

/**
 * `audit_logs` — журнал пользовательских и значимых системных действий (§4.15).
 *
 * Журнал не удаляется каскадно при удалении проекта: `project_id` становится
 * `NULL`, чтобы сохранить историю.
 */
export const auditLogs = sqliteTable(
  'audit_logs',
  {
    id: text('id').primaryKey(),
    projectId: text('project_id'),
    actor: text('actor').notNull(),
    action: text('action').notNull(),
    entityType: text('entity_type', { enum: AUDIT_ENTITY_TYPE_VALUES }).notNull(),
    entityId: text('entity_id'),
    summary: text('summary').notNull(),
    detailsJson: text('details_json').notNull(),
    createdAt: integer('created_at').notNull(),
  },
  (table) => [
    index('idx_audit_project_created').on(table.projectId, table.createdAt),
    index('idx_audit_entity').on(table.entityType, table.entityId, table.createdAt),
    index('idx_audit_action_created').on(table.action, table.createdAt),
    foreignKey({
      columns: [table.projectId],
      foreignColumns: [projects.id],
      name: 'fk_audit_logs_projects',
    })
      .onDelete('set null')
      .onUpdate('no action'),
    check('chk_audit_logs_entity_type', inListCheck(table.entityType, AUDIT_ENTITY_TYPE_VALUES)),
    check('chk_audit_logs_details_json', jsonValidCheck(table.detailsJson)),
  ],
);
