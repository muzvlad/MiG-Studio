-- Триггеры схемы M&G Studio.
--
-- Источник: `docs/DATABASE_SCHEMA.md` §4.5.1, §4.5.2, §4.5.3 и §4.6.
--
-- Этот файл — единственный источник DDL триггеров. Скрипт
-- `scripts/finalize-foundation-migration.mjs` переносит его в миграцию
-- `drizzle/0000_foundation.sql`, поэтому текст не дублируется вручную.
--
-- Триггеры 1–7 воспроизводят DDL документа дословно. Триггеры 8–9 следуют из
-- прозаического требования §4.6 («Для canonical projection создаются дополнительные
-- triggers: content-поля ... неизменяемы, удаление запрещено, а insert проверяет
-- совпадение projection с authoritative version»): имена для них в документе не
-- указаны, поэтому они даны по конвенции `trg_canonical_projection_*`.
--
-- Отличие от текста документа: у `trg_canonical_version_timestamps_required` список
-- колонок в `UPDATE OF` расширен на `submitted_at`, `approved_at`, `archived_at`.
-- Документ перечисляет только `status`, при этом TC-12-06 требует, чтобы очистка
-- `submitted_at` у pending-версии отклонялась базой. Расширение сохраняет все
-- переходы, описанные в §4.5.3, и делает документированный тест исполнимым.

CREATE TRIGGER trg_canonical_version_status_transition
BEFORE UPDATE OF status ON canonical_asset_versions
WHEN NOT (
  (OLD.status = 'draft'            AND NEW.status IN ('pending_approval', 'archived'))
  OR (OLD.status = 'pending_approval' AND NEW.status IN ('draft', 'approved', 'archived'))
  OR (OLD.status = 'approved'       AND NEW.status = 'archived')
  OR (OLD.status = 'archived'       AND NEW.status = 'approved')
)
BEGIN
  SELECT RAISE(ABORT, 'invalid canonical version status transition');
END;
--> statement-breakpoint

CREATE TRIGGER trg_canonical_version_approved_sets_entity_status
AFTER UPDATE OF status ON canonical_asset_versions
WHEN NEW.status = 'approved'
BEGIN
  UPDATE canonical_assets SET status = 'approved' WHERE id = NEW.canonical_asset_id;
END;
--> statement-breakpoint

CREATE TRIGGER trg_canonical_version_archived_recomputes_entity_status
AFTER UPDATE OF status ON canonical_asset_versions
WHEN NEW.status = 'archived'
BEGIN
  UPDATE canonical_assets SET status = CASE
    WHEN EXISTS (SELECT 1 FROM canonical_asset_versions v
                 WHERE v.canonical_asset_id = NEW.canonical_asset_id AND v.status = 'approved')
      THEN 'approved'
    WHEN EXISTS (SELECT 1 FROM canonical_asset_versions v2
                 WHERE v2.canonical_asset_id = NEW.canonical_asset_id AND v2.status = 'pending_approval')
      THEN 'pending_approval'
    WHEN EXISTS (SELECT 1 FROM canonical_asset_versions v3
                 WHERE v3.canonical_asset_id = NEW.canonical_asset_id AND v3.status = 'draft')
      THEN 'draft'
    ELSE 'archived' END
  WHERE id = NEW.canonical_asset_id;
END;
--> statement-breakpoint

CREATE TRIGGER trg_canonical_version_content_immutable
BEFORE UPDATE OF stored_path, mime_type, size_bytes, checksum_sha256,
                  original_filename, version_number
ON canonical_asset_versions
BEGIN
  SELECT RAISE(ABORT, 'canonical asset version content is immutable');
END;
--> statement-breakpoint

CREATE TRIGGER trg_canonical_version_delete_protected
BEFORE DELETE ON canonical_asset_versions
BEGIN
  SELECT RAISE(ABORT, 'canonical asset versions cannot be deleted');
END;
--> statement-breakpoint

CREATE TRIGGER trg_canonical_projection_delete_protected
BEFORE DELETE ON assets
WHEN OLD.is_canonical = 1
BEGIN
  SELECT RAISE(ABORT, 'canonical asset projection cannot be deleted');
END;
--> statement-breakpoint

CREATE TRIGGER trg_canonical_version_timestamps_required
BEFORE UPDATE OF status, submitted_at, approved_at, archived_at ON canonical_asset_versions
WHEN (NEW.status = 'pending_approval' AND NEW.submitted_at IS NULL)
  OR (NEW.status = 'approved'       AND NEW.approved_at  IS NULL)
  OR (NEW.status = 'archived'       AND NEW.archived_at  IS NULL)
  OR (NEW.status = 'approved'       AND NEW.archived_at IS NOT NULL)
BEGIN
  SELECT RAISE(ABORT, 'canonical version status requires matching timestamp');
END;
--> statement-breakpoint

CREATE TRIGGER trg_canonical_projection_content_immutable
BEFORE UPDATE OF canonical_version_id, stored_path, mime_type, size_bytes, checksum_sha256
ON assets
WHEN OLD.is_canonical = 1
BEGIN
  SELECT RAISE(ABORT, 'canonical asset projection content is immutable');
END;
--> statement-breakpoint

CREATE TRIGGER trg_canonical_projection_insert_consistent
BEFORE INSERT ON assets
WHEN NEW.is_canonical = 1
BEGIN
  SELECT RAISE(ABORT, 'canonical asset projection does not match authoritative version')
  WHERE NOT EXISTS (
    SELECT 1 FROM canonical_asset_versions v
    WHERE v.id = NEW.canonical_version_id
      AND v.stored_path = NEW.stored_path
      AND v.mime_type = NEW.mime_type
      AND v.size_bytes = NEW.size_bytes
      AND v.checksum_sha256 = NEW.checksum_sha256
  );
END;
