/**
 * Библиотека анимационных клипов.
 *
 * Соответствие: `docs/DATABASE_SCHEMA.md` §4.26.
 *
 * Клип — переиспользуемое движение персонажа: набор дорожек с ключевыми
 * кадрами, адресуемых по семантическим ролям костей. Клип принадлежит
 * проекту, поэтому работает у любого персонажа, чей профиль сопоставляет роли
 * с костями.
 *
 * Клип не хранит байты и не привязан к персонажу: это переиспользуемый
 * артефакт постановки, а не часть тела.
 */
import { sql } from 'drizzle-orm';
import {
  booleanCheck,
  inListCheck,
  jsonValidCheck,
  notEarlierThanCheck,
  positiveCheck,
} from './checks.js';
import { check, foreignKey, index, integer, sqliteTable, text, uniqueIndex } from 'drizzle-orm/sqlite-core';

import { ANIMATION_CLIP_CATEGORY_VALUES, APPROVAL_STATUS_VALUES } from '@mig-studio/shared';

import { projects } from './project-scope.js';

/**
 * `animation_clips` — клип библиотеки анимации проекта (§4.26).
 *
 * Имя клипа уникально среди клипов в работе: черновик и отправленный на
 * проверку клип не могут занимать одно имя. Утверждённый клип с тем же именем
 * может существовать одновременно с черновиком — так правится движение, не
 * ломая уже собранные сцены.
 *
 * Partial unique index `uq_animation_clip_one_approved` — единственный
 * механизм, который делает «не более одного утверждённого клипа на имя»
 * свойством самой БД, а не дисциплиной приложения.
 */
export const animationClips = sqliteTable(
  'animation_clips',
  {
    id: text('id').primaryKey(),
    projectId: text('project_id').notNull(),
    name: text('name').notNull(),
    category: text('category', { enum: ANIMATION_CLIP_CATEGORY_VALUES }).notNull(),
    status: text('status', { enum: APPROVAL_STATUS_VALUES }).notNull(),
    documentJson: text('document_json').notNull(),
    durationMs: integer('duration_ms').notNull(),
    loop: integer('loop').notNull(),
    createdBy: text('created_by').notNull(),
    createdAt: integer('created_at').notNull(),
    updatedAt: integer('updated_at').notNull(),
    submittedAt: integer('submitted_at'),
    approvedAt: integer('approved_at'),
    archivedAt: integer('archived_at'),
  },
  (table) => [
    uniqueIndex('uq_animation_clip_active_name')
      .on(table.projectId, table.name)
      .where(sql`${table.status} in ('draft', 'pending_approval')`),
    uniqueIndex('uq_animation_clip_one_approved')
      .on(table.projectId, table.name)
      .where(sql`${table.status} = 'approved'`),
    index('idx_animation_clips_project_status').on(table.projectId, table.status),
    index('idx_animation_clips_project_category').on(table.projectId, table.category),
    foreignKey({
      columns: [table.projectId],
      foreignColumns: [projects.id],
      name: 'fk_animation_clips_projects',
    })
      .onDelete('cascade')
      .onUpdate('no action'),
    check('chk_animation_clips_category', inListCheck(table.category, ANIMATION_CLIP_CATEGORY_VALUES)),
    check('chk_animation_clips_status', inListCheck(table.status, APPROVAL_STATUS_VALUES)),
    check('chk_animation_clips_duration_ms', positiveCheck(table.durationMs)),
    check('chk_animation_clips_loop', booleanCheck(table.loop)),
    check('chk_animation_clips_document_json', jsonValidCheck(table.documentJson)),
    check('chk_animation_clips_updated_at', notEarlierThanCheck(table.updatedAt, table.createdAt)),
  ],
);
