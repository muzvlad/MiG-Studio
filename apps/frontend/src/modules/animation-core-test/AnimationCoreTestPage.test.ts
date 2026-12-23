import { describe, expect, it, vi } from 'vitest';

import AnimationCoreTestPage from './AnimationCoreTestPage.vue';
import { mountWithApi } from '../../test/harness';
import type { ApiClient } from '../../shared/api/client';

const PROJECT_ID = 'project-1';

describe('страница ядра анимации', () => {
  it('монтируется и ставит рендер в очередь', async () => {
    const renderAnimationCoreTest = vi.fn(async (_projectId: string) => ({ jobId: 'job-1' }));
    const wrapper = await mountWithApi(AnimationCoreTestPage, {
      props: { projectId: PROJECT_ID },
      api: { renderAnimationCoreTest } satisfies Partial<ApiClient>,
    });

    expect(wrapper.text()).toContain('Статус рендеринга: idle');

    await wrapper.get('button').trigger('click');

    expect(renderAnimationCoreTest).toHaveBeenCalledWith(PROJECT_ID);
  });
});
