/**
 * Реестр типов задач.
 *
 * Тип задачи не ограничивается CHECK-constraint'ом в БД: новые worker types
 * должны добавляться без изменения базовой таблицы, а валидный тип проверяется
 * registry при enqueue (`docs/DATABASE_SCHEMA.md` §4.12). Реестр отвечает на
 * два вопроса: какая роль профиля выдачи требуется задаче и является ли тип
 * тяжёлым (heavy concurrency равен 1, §10.2).
 */
import type { JobType, OutputProfileRole } from '@mig-studio/shared';

/** Свойства типа задачи. */
export interface JobTypeDefinition {
  readonly type: JobType;
  /** Тяжёлый тип: выполняется отдельным процессом, concurrency равен 1. */
  readonly heavy: boolean;
  /**
   * Роль профиля выдачи по умолчанию.
   *
   * `null` — профиль выдачи задаче не требуется. Значение можно переопределить
   * при постановке (`outputProfileRole` в теле запроса).
   */
  readonly profileRole: OutputProfileRole | null;
}

/** Реестр типов задач. */
export const JOB_TYPE_DEFINITIONS: Readonly<Record<JobType, JobTypeDefinition>> = {
  'diagnostic.demo': { type: 'diagnostic.demo', heavy: false, profileRole: null },
  'diagnostic.publish': { type: 'diagnostic.publish', heavy: false, profileRole: null },
  render_scene: { type: 'render_scene', heavy: true, profileRole: 'master' },
  assemble_episode: { type: 'assemble_episode', heavy: true, profileRole: 'master' },
  export_video: { type: 'export_video', heavy: true, profileRole: 'master' },
  generate_image: { type: 'generate_image', heavy: true, profileRole: null },
  generate_video: { type: 'generate_video', heavy: true, profileRole: null },
  generate_audio: { type: 'generate_audio', heavy: true, profileRole: null },
  prepare_animation: { type: 'prepare_animation', heavy: true, profileRole: null },
  quality_check: { type: 'quality_check', heavy: false, profileRole: null },
};

/**
 * Возвращает описание типа задачи или `null`, если тип неизвестен.
 *
 * Неизвестный тип отклоняется при постановке: типы без записи в реестре не
 * имеют ни профиля, ни исполнителя.
 */
export function findJobTypeDefinition(type: string): JobTypeDefinition | null {
  const definition = JOB_TYPE_DEFINITIONS[type as JobType];
  return definition ?? null;
}
