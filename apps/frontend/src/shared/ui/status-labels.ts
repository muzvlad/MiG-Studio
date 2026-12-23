/**
 * Подписи и тона статусов.
 *
 * Машиные значения статусов приходят из `@mig-studio/shared`; интерфейс
 * показывает русские подписи и смысловой цвет. Неизвестное значение не
 * скрывается: оно показывается как есть, чтобы расхождение контракта было
 * заметно, а не тихо маскировалось.
 */

/** Смысловой тон статуса. */
export type StatusTone = 'neutral' | 'active' | 'success' | 'warning' | 'danger' | 'info';

const STATUS_LABELS: Readonly<Record<string, string>> = {
  // Проекты и профили выдачи.
  active: 'Активный',
  archived: 'В архиве',
  // Эпизоды.
  idea: 'Идея',
  scripting: 'Сценарий',
  storyboard: 'Раскадровка',
  production: 'Производство',
  review: 'Проверка',
  completed: 'Завершён',
  // Готовность сцены.
  draft: 'Черновик',
  ready_for_assets: 'Ждёт материалов',
  ready_for_animation: 'Ждёт анимации',
  ready_for_render: 'Готов к рендеру',
  approved: 'Утверждён',
  // Задачи.
  queued: 'В очереди',
  running: 'Выполняется',
  failed: 'Ошибка',
  cancelled: 'Отменена',
  // Попытки выполнения.
  assigned: 'Назначена',
  publishing: 'Публикуется',
  succeeded: 'Успешно',
  superseded: 'Заменена',
  // Персонажи.
  pending_approval: 'Ждёт утверждения',
  // Видео: решения по варианту и готовность файлов модели.
  pending: 'Ожидает решения',
  accepted: 'Принят',
  rejected: 'Отклонён',
  verified: 'Проверен',
  available: 'Файлы найдены',
  missing: 'Файл отсутствует',
  corrupt: 'Файл повреждён',
  unknown: 'Проверка невозможна',
  review_required: 'Требует проверки',
  not_allowed: 'Запрещено',
};

const STATUS_TONES: Readonly<Record<string, StatusTone>> = {
  active: 'active',
  archived: 'neutral',
  idea: 'neutral',
  scripting: 'info',
  storyboard: 'info',
  production: 'active',
  review: 'warning',
  completed: 'success',
  draft: 'neutral',
  ready_for_assets: 'warning',
  ready_for_animation: 'warning',
  ready_for_render: 'active',
  approved: 'success',
  queued: 'info',
  running: 'active',
  failed: 'danger',
  cancelled: 'neutral',
  assigned: 'info',
  publishing: 'active',
  succeeded: 'success',
  superseded: 'neutral',
  pending_approval: 'warning',
  pending: 'warning',
  accepted: 'success',
  rejected: 'neutral',
  verified: 'success',
  available: 'success',
  missing: 'danger',
  corrupt: 'danger',
  unknown: 'warning',
  review_required: 'warning',
  not_allowed: 'danger',
};

/** Возвращает русскую подпись статуса. */
export function statusLabel(value: string): string {
  return STATUS_LABELS[value] ?? value;
}

/** Возвращает смысловой тон статуса. */
export function statusTone(value: string): StatusTone {
  return STATUS_TONES[value] ?? 'neutral';
}
