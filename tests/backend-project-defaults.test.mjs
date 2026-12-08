/**
 * Тест согласованности defaults домена и seed-команды.
 *
 * Defaults проекта определены в backend-модуле (`modules/projects/project-defaults.ts`),
 * а seed использует собственные константы (`scripts/lib/db-seed-data.mjs`). Два
 * набора значений обязаны совпадать: иначе проект, созданный через API, и
 * проект, созданный seed'ом, будут иметь разную техническую основу.
 *
 * Тест сравнивает оба набора напрямую: seed выполняется на реальной БД только
 * в интеграционных сценариях, а здесь важна сама согласованность значений.
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
  DEFAULT_BIBLE_METADATA,
  DEFAULT_BIBLE_SCRIPT_RULES,
  DEFAULT_BIBLE_VISUAL_STYLE,
  DEFAULT_OUTPUT_PROFILES,
  DEFAULT_PRODUCTION_SETTINGS,
} from '../apps/backend/dist/modules/projects/project-defaults.js';
import {
  BIBLE_SCRIPT_RULES,
  BIBLE_VISUAL_STYLE,
  DEFAULT_OUTPUT_PROFILES as SEED_OUTPUT_PROFILES,
  PRODUCTION_SETTINGS,
} from '../scripts/lib/db-seed-data.mjs';

test('defaults Bible совпадают с seed-командой', () => {
  assert.deepEqual(DEFAULT_BIBLE_VISUAL_STYLE, BIBLE_VISUAL_STYLE);
  assert.deepEqual(DEFAULT_BIBLE_SCRIPT_RULES, BIBLE_SCRIPT_RULES);
  assert.deepEqual(DEFAULT_BIBLE_METADATA, {});
});

test('defaults Production Settings совпадают с seed-командой', () => {
  assert.deepEqual(DEFAULT_PRODUCTION_SETTINGS, PRODUCTION_SETTINGS);
});

test('DEFAULT_OUTPUT_PROFILES совпадают с seed-командой', () => {
  assert.deepEqual(DEFAULT_OUTPUT_PROFILES, SEED_OUTPUT_PROFILES);
});
