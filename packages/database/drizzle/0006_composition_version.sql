-- Миграция 0006_composition_version: версия композиции для оптимистичной блокировки.
--
-- Добавляет колонку `composition_version` в таблицу `scenes` для предотвращения
-- lost-update при параллельном сохранении композиции.
-- Начальное значение 1 для существующих строк.

ALTER TABLE `scenes` ADD COLUMN `composition_version` INTEGER NOT NULL DEFAULT 1;

-- Индекс не нужен: колонка используется только в WHERE внутри транзакции.