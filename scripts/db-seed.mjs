#!/usr/bin/env node
/**
 * Идемпотентный bootstrap данных студии.
 *
 * Команда `npm run db:seed` выполняется после `npm run migrate` и создаёт только
 * техническую основу студии:
 *
 * - проект «Мирон и Гера»;
 * - Bible defaults (пустые редактируемые секции);
 * - Production Settings defaults (технические значения, не художественные);
 * - два Output Profile по умолчанию: `master` (16:9) и `adapted` (9:16);
 * - строки реестра интеграций;
 * - глобальные `app_settings`.
 *
 * Seed не создаёт персонажей, биографии, изображения и фиктивные episode/job data:
 * такие данные были бы выдуманным пользовательским содержимым.
 *
 * Идемпотентность: повторный запуск не создаёт дубликатов и не перезаписывает
 * пользовательские правки — уже существующие записи не трогаются.
 *
 * Проверки наличия выполняются параметризованными SQL-запросами к соединению
 * better-sqlite3, а записи — через Drizzle-схему пакета. Так корневой скрипт не
 * зависит от внутренних модулей `@mig-studio/database` и от ORM вне её границы.
 */
import { existsSync } from 'node:fs';
import { randomUUID } from 'node:crypto';

import {
  appSettings,
  auditLogs,
  integrations,
  openStorageConnection,
  outputProfiles,
  productionSettings,
  projectBible,
  projects,
  resolveDatabasePath,
  resolveMigrationsFolder,
  withTransaction,
} from '@mig-studio/database';

import {
  BIBLE_SCRIPT_RULES,
  BIBLE_VISUAL_STYLE,
  DEFAULT_OUTPUT_PROFILES,
  DEFAULT_PROJECT_ID,
  DEFAULT_PROJECT_NAME,
  INTEGRATION_REGISTRY,
  PRODUCTION_SETTINGS,
  buildAppSettings,
} from './lib/db-seed-data.mjs';
import { assertDatabasePackageBuilt, resolveStorageRoot } from './lib/storage-config.mjs';

assertDatabasePackageBuilt();

const storageRoot = resolveStorageRoot();
const databasePath = resolveDatabasePath({ storageRoot });

if (!existsSync(databasePath)) {
  process.stderr.write(
    `база данных не найдена: ${databasePath}\n` +
      'Сначала выполните `npm run migrate`.\n',
  );
  process.exit(1);
}

if (!existsSync(resolveMigrationsFolder())) {
  process.stderr.write(
    'каталог миграций не найден — пакет @mig-studio/database собран неполностью\n',
  );
  process.exit(1);
}

const connection = openStorageConnection({ storageRoot });
const now = Date.now();

/** Количество созданных записей по каждому виду сущности. */
const created = {
  project: 0,
  bible: 0,
  productionSettings: 0,
  outputProfiles: 0,
  integrations: 0,
  appSettings: 0,
  auditLogs: 0,
};

try {
  withTransaction(connection.client, (tx) => {
    const sqlite = connection.sqlite;

    // Проект. Сначала ищем существующий проект по имени: seed не должен создавать
    // второй проект с тем же названием, даже если его идентификатор отличается.
    const existingProject = sqlite
      .prepare('SELECT id FROM projects WHERE name = ?')
      .get(DEFAULT_PROJECT_NAME);

    let projectId;
    if (existingProject !== undefined) {
      projectId = existingProject.id;
    } else {
      projectId = DEFAULT_PROJECT_ID;
      tx.insert(projects)
        .values({
          id: projectId,
          name: DEFAULT_PROJECT_NAME,
          description: '',
          status: 'active',
          createdAt: now,
          updatedAt: now,
        })
        .onConflictDoNothing()
        .run();
      created.project += 1;
    }

    // Bible defaults.
    const existingBible = sqlite
      .prepare('SELECT id FROM project_bible WHERE project_id = ?')
      .get(projectId);
    if (existingBible === undefined) {
      tx.insert(projectBible)
        .values({
          id: randomUUID(),
          projectId,
          visualStyleJson: JSON.stringify(BIBLE_VISUAL_STYLE),
          scriptRulesJson: JSON.stringify(BIBLE_SCRIPT_RULES),
          metadataJson: JSON.stringify({}),
          createdAt: now,
          updatedAt: now,
        })
        .onConflictDoNothing()
        .run();
      created.bible += 1;
    }

    // Production Settings defaults.
    const existingProductionSettings = sqlite
      .prepare('SELECT id FROM production_settings WHERE project_id = ?')
      .get(projectId);
    if (existingProductionSettings === undefined) {
      tx.insert(productionSettings)
        .values({
          id: randomUUID(),
          projectId,
          fps: PRODUCTION_SETTINGS.fps,
          masterWidth: PRODUCTION_SETTINGS.masterWidth,
          masterHeight: PRODUCTION_SETTINGS.masterHeight,
          masterAspectRatio: PRODUCTION_SETTINGS.masterAspectRatio,
          renderSettingsJson: JSON.stringify(PRODUCTION_SETTINGS.renderSettings),
          exportSettingsJson: JSON.stringify(PRODUCTION_SETTINGS.exportSettings),
          productionSettingsJson: JSON.stringify(PRODUCTION_SETTINGS.productionSettings),
          createdAt: now,
          updatedAt: now,
        })
        .onConflictDoNothing()
        .run();
      created.productionSettings += 1;
    }

    // Output Profile по умолчанию. Partial unique index разрешает только одну
    // активную запись на роль, поэтому наличие проверяется по роли и статусу.
    for (const profile of DEFAULT_OUTPUT_PROFILES) {
      const existingProfile = sqlite
        .prepare(
          "SELECT id FROM output_profiles WHERE project_id = ? AND role = ? AND status = 'active'",
        )
        .get(projectId, profile.role);
      if (existingProfile !== undefined) {
        continue;
      }
      tx.insert(outputProfiles)
        .values({
          id: randomUUID(),
          projectId,
          role: profile.role,
          name: profile.name,
          aspectRatio: profile.aspectRatio,
          width: profile.width,
          height: profile.height,
          exportContainer: profile.exportContainer,
          codec: profile.codec,
          bitrate: profile.bitrate,
          subtitleSettingsJson: JSON.stringify(profile.subtitleSettings),
          reframePolicyJson: JSON.stringify(profile.reframePolicy),
          revision: 1,
          status: 'active',
          createdAt: now,
          updatedAt: now,
        })
        .run();
      created.outputProfiles += 1;
    }

    // Реестр интеграций: статус `not_checked`, версия ещё не обнаружена.
    for (const integration of INTEGRATION_REGISTRY) {
      const existingIntegration = sqlite
        .prepare('SELECT id FROM integrations WHERE key = ?')
        .get(integration.key);
      if (existingIntegration !== undefined) {
        continue;
      }
      tx.insert(integrations)
        .values({
          id: randomUUID(),
          key: integration.key,
          displayName: integration.displayName,
          kind: integration.kind,
          status: 'not_checked',
          version: null,
          lastCheckedAt: null,
          detailsJson: JSON.stringify({}),
          createdAt: now,
          updatedAt: now,
        })
        .onConflictDoNothing()
        .run();
      created.integrations += 1;
    }

    // Глобальные настройки приложения.
    for (const setting of buildAppSettings(projectId)) {
      const existingSetting = sqlite
        .prepare('SELECT key FROM app_settings WHERE key = ?')
        .get(setting.key);
      if (existingSetting !== undefined) {
        continue;
      }
      tx.insert(appSettings)
        .values({
          key: setting.key,
          valueJson: JSON.stringify(setting.value),
          updatedAt: now,
        })
        .onConflictDoNothing()
        .run();
      created.appSettings += 1;
    }

    // Audit log создания проекта (`docs/DATABASE_SCHEMA.md` §6.1).
    const existingAudit = sqlite
      .prepare(
        "SELECT id FROM audit_logs WHERE entity_type = 'project' AND entity_id = ? AND action = 'project.seeded'",
      )
      .get(projectId);
    if (existingAudit === undefined) {
      tx.insert(auditLogs)
        .values({
          id: randomUUID(),
          projectId,
          actor: 'local_user',
          action: 'project.seeded',
          entityType: 'project',
          entityId: projectId,
          summary: 'Создана начальная конфигурация проекта «Мирон и Гера»',
          detailsJson: JSON.stringify({ source: 'db:seed' }),
          createdAt: now,
        })
        .run();
      created.auditLogs += 1;
    }
  });

  process.stdout.write(`storage root: ${storageRoot}\n`);
  process.stdout.write(`база данных: ${databasePath}\n`);
  process.stdout.write(
    'создано записей: ' +
      `project=${created.project}, bible=${created.bible}, ` +
      `production_settings=${created.productionSettings}, ` +
      `output_profiles=${created.outputProfiles}, integrations=${created.integrations}, ` +
      `app_settings=${created.appSettings}, audit_logs=${created.auditLogs}\n`,
  );
} catch (error) {
  process.stderr.write(`ошибка seed: ${error instanceof Error ? error.message : String(error)}\n`);
  process.exitCode = 1;
} finally {
  connection.close();
}
