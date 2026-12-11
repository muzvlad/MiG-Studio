/**
 * Тесты карточки задачи.
 *
 * Проверяется работа опроса: состояние задачи обновляется часто, журнал — реже
 * и постранично, а завершённая задача больше не опрашивается.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { JobLogResponse, JobResponse } from '@mig-studio/contracts';

import JobPage from './JobPage.vue';
import { mountWithApi } from '../../test/harness';

const JOB_ID = 'job-1';

/** Собирает задачу с заданным состоянием. */
function job(status: JobResponse['status']): JobResponse {
  return {
    id: JOB_ID,
    projectId: 'project-1',
    episodeId: 'episode-1',
    sceneId: 'scene-1',
    type: 'diagnostic.demo',
    status,
    progress: status === 'completed' ? 100 : 40,
    input: {},
    output: null,
    errorCode: null,
    errorMessage: null,
    attempts: 1,
    maxAttempts: 1,
    cancelRequestedAt: null,
    workerId: 'worker-1',
    protocolVersion: '1',
    createdAt: '2026-12-11T00:00:00.000Z',
    startedAt: '2026-12-11T00:00:01.000Z',
    finishedAt: status === 'completed' ? '2026-12-11T00:00:02.000Z' : null,
    heartbeatAt: '2026-12-11T00:00:02.000Z',
  };
}

/** Страница журнала без записей. */
const emptyLogPage = { items: [], hasMore: false, nextBefore: null };

/** Запись журнала задачи. */
function logEntry(id: number): JobLogResponse {
  return {
    id,
    level: 'info',
    message: id === 1 ? 'первая запись' : 'вторая запись',
    data: null,
    attemptId: null,
    createdAt: '2026-12-11T00:00:02.000Z',
  };
}

afterEach(() => {
  vi.useRealTimers();
});

describe('карточка задачи', () => {
  it('активная задача опрашивается часто, журнал — реже', async () => {
    vi.useFakeTimers();
    const getJob = vi.fn(async () => job('running'));
    const listJobLogs = vi.fn(async () => emptyLogPage);

    const wrapper = await mountWithApi(JobPage, {
      props: { jobId: JOB_ID },
      api: {
        getJob,
        listJobAttempts: vi.fn(async () => []),
        listJobLogs,
      },
    });
    await vi.advanceTimersByTimeAsync(0);

    expect(getJob).toHaveBeenCalledTimes(1);
    expect(listJobLogs).toHaveBeenCalledTimes(1);

    await vi.advanceTimersByTimeAsync(1500);
    expect(getJob).toHaveBeenCalledTimes(2);
    expect(listJobLogs).toHaveBeenCalledTimes(1);

    await vi.advanceTimersByTimeAsync(3500);
    expect(getJob).toHaveBeenCalledTimes(4);
    expect(listJobLogs).toHaveBeenCalledTimes(2);

    wrapper.unmount();
  });

  it('после завершения задачи опрос прекращается, а журнал читается целиком', async () => {
    vi.useFakeTimers();
    let status: JobResponse['status'] = 'running';
    const getJob = vi.fn(async () => job(status));
    const listJobLogs = vi.fn(async () => emptyLogPage);

    const wrapper = await mountWithApi(JobPage, {
      props: { jobId: JOB_ID },
      api: {
        getJob,
        listJobAttempts: vi.fn(async () => []),
        listJobLogs,
      },
    });
    await vi.advanceTimersByTimeAsync(0);
    expect(getJob).toHaveBeenCalledTimes(1);
    expect(listJobLogs).toHaveBeenCalledTimes(1);

    status = 'completed';
    await vi.advanceTimersByTimeAsync(1500);
    expect(getJob).toHaveBeenCalledTimes(2);

    // Завершённая задача: журнал читается целиком, опрос прекращается.
    expect(listJobLogs.mock.calls.length).toBeGreaterThan(1);
    const callsAfterFinish = getJob.mock.calls.length;
    await vi.advanceTimersByTimeAsync(10_000);
    expect(getJob).toHaveBeenCalledTimes(callsAfterFinish);

    wrapper.unmount();
  });

  it('история журнала подгружается по кнопке «Показать ещё»', async () => {
    vi.useFakeTimers();
    const listJobLogs = vi.fn(async (_jobId: string, options?: { before?: number }) =>
      options?.before === undefined
        ? { items: [logEntry(2)], hasMore: true, nextBefore: 2 }
        : { items: [logEntry(1)], hasMore: false, nextBefore: null },
    );

    const wrapper = await mountWithApi(JobPage, {
      props: { jobId: JOB_ID },
      api: {
        getJob: vi.fn(async () => job('running')),
        listJobAttempts: vi.fn(async () => []),
        listJobLogs,
      },
    });
    await vi.advanceTimersByTimeAsync(0);

    const moreButton = wrapper.findAll('button').find((button) => button.text() === 'Показать ещё');
    expect(moreButton).toBeDefined();

    await moreButton?.trigger('click');
    await vi.advanceTimersByTimeAsync(0);

    expect(listJobLogs).toHaveBeenCalledWith(JOB_ID, { limit: 200, before: 2 });
    expect(wrapper.text()).toContain('первая запись');

    wrapper.unmount();
  });
});
