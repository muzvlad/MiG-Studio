/**
 * Тесты формы Production Settings и формы профиля вывода.
 *
 * Проверяется поведение интерфейса: данные приходят с сервера, формы держат
 * состояния loading/empty/error/disabled, сохранение уходит в собственный
 * ресурс проекта, а архивирование профиля требует подтверждения.
 */
import { beforeEach, describe, expect, it, vi, type Mock } from 'vitest';
import { flushPromises, type VueWrapper } from '@vue/test-utils';
import type {
  HealthResponse,
  OutputProfileCreateRequest,
  OutputProfileResponse,
  ProductionSettingsResponse,
  ProductionSettingsUpdateRequest,
  VersionResponse,
} from '@mig-studio/contracts';

import { ApiError } from '../../shared/api/errors';
import SettingsPage from './SettingsPage.vue';
import { mountWithApi } from '../../test/harness';

const PROJECT_ID = '11111111-1111-4111-8111-111111111111';

const health: HealthResponse = {
  status: 'ok',
  service: 'mig-studio-backend',
  uptimeSeconds: 10,
  database: { status: 'ok', schemaVersion: '0001' },
};

const version: VersionResponse = {
  service: 'mig-studio-backend',
  version: '0.1.0',
  schemaVersion: '0001',
  build: { nodeVersion: 'v24.23.0' },
};

const settings: ProductionSettingsResponse = {
  projectId: PROJECT_ID,
  fps: 24,
  masterWidth: 1920,
  masterHeight: 1080,
  masterAspectRatio: '16:9',
  renderSettings: { preset: 'quality' },
  exportSettings: { audio: 'aac' },
  productionSettings: { deadline: 'weekly' },
  updatedAt: '2026-12-09T00:00:00.000Z',
};

const profile: OutputProfileResponse = {
  id: 'profile-1',
  projectId: PROJECT_ID,
  role: 'adapted',
  name: 'Адаптация 9:16',
  aspectRatio: '9:16',
  width: 1080,
  height: 1920,
  exportContainer: 'mp4',
  codec: 'h264',
  bitrate: '8M',
  subtitleSettings: {
    mode: 'burn_in',
    fontFamily: 'Inter',
    fontSizePx: 48,
    marginPx: 80,
    language: 'ru',
  },
  reframePolicy: {
    policy: 'fit_center_safe_area',
    safeArea: { top: 0.05, bottom: 0.05, left: 0.05, right: 0.05 },
  },
  status: 'active',
  revision: 1,
  createdAt: '2026-12-09T00:00:00.000Z',
  updatedAt: '2026-12-09T00:00:00.000Z',
};

/** Сигнатура обновления production-параметров. */
type UpdateSettingsFn = (
  projectId: string,
  input: ProductionSettingsUpdateRequest,
) => Promise<ProductionSettingsResponse>;

/** Сигнатура создания профиля вывода. */
type CreateProfileFn = (
  projectId: string,
  input: OutputProfileCreateRequest,
) => Promise<OutputProfileResponse>;

/** Сигнатура архивирования профиля вывода. */
type ArchiveProfileFn = (
  projectId: string,
  profileId: string,
) => Promise<OutputProfileResponse>;

/** Заглушка обновления production-параметров. */
type UpdateSettingsMock = Mock<UpdateSettingsFn>;

/** Заглушка создания профиля вывода. */
type CreateProfileMock = Mock<CreateProfileFn>;

/** Заглушка архивирования профиля вывода. */
type ArchiveProfileMock = Mock<ArchiveProfileFn>;

/**
 * Находит форму страницы по подписи её кнопки отправки.
 *
 * На странице три формы с одинаковым классом, поэтому форма определяется
 * своей кнопкой, а не порядком в разметке.
 */
function findFormBySubmitLabel(wrapper: VueWrapper, label: string) {
  const form = wrapper.findAll('form.settings__form').find((candidate) =>
    candidate.findAll('button[type="submit"]').some((button) => button.text() === label),
  );
  if (form === undefined) {
    throw new Error(`Форма с кнопкой «${label}» не найдена.`);
  }
  return form;
}

/** API-заглушка страницы настроек: только те методы, что нужны тесту. */
function createSettingsApi(overrides: {
  readonly settings?: ProductionSettingsResponse | null;
  readonly profiles?: OutputProfileResponse[];
  readonly settingsError?: ApiError;
  readonly updateSettings?: UpdateSettingsMock;
  readonly createProfile?: CreateProfileMock;
  readonly archiveProfile?: ArchiveProfileMock;
} = {}) {
  return {
    getHealth: vi.fn(async () => health),
    getVersion: vi.fn(async () => version),
    getStorageDiagnostics: vi.fn(async () => ({
      orphans: [],
      orphanMaxAgeHours: 24,
      checkedAt: '2026-12-09T00:00:00.000Z',
    })),
    listIntegrations: vi.fn(async () => []),
    listVoiceModels: vi.fn(async () => []),
    getProductionSettings: vi.fn(async () => {
      if (overrides.settingsError !== undefined) {
        throw overrides.settingsError;
      }
      return overrides.settings ?? settings;
    }),
    listOutputProfiles: vi.fn(async () => overrides.profiles ?? [profile]),
    updateProductionSettings: overrides.updateSettings ?? vi.fn(async () => settings),
    createOutputProfile: overrides.createProfile ?? vi.fn(async () => profile),
    updateOutputProfile: vi.fn(async () => profile),
    archiveOutputProfile: overrides.archiveProfile ?? vi.fn(async () => ({ ...profile, status: 'archived' })),
  };
}

describe('SettingsPage: Production Settings', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('показывает состояние загрузки до ответа сервера', async () => {
    const api = createSettingsApi();
    const wrapper = await mountWithApi(SettingsPage, { api, projectId: PROJECT_ID });

    expect(wrapper.find('[data-state="loading"]').exists()).toBe(true);

    await flushPromises();

    expect(wrapper.find('[data-state="loading"]').exists()).toBe(false);
  });

  it('заполняет форму значениями, прочитанными с сервера', async () => {
    const api = createSettingsApi();
    const wrapper = await mountWithApi(SettingsPage, { api, projectId: PROJECT_ID });

    await flushPromises();

    const form = findFormBySubmitLabel(wrapper, 'Сохранить параметры');

    const fpsInput = form.get('input[type="number"]');
    expect((fpsInput.element as HTMLInputElement).value).toBe('24');

    const textareas = form.findAll('textarea.settings__json');
    expect(textareas).toHaveLength(3);
    expect((textareas[0]?.element as HTMLTextAreaElement).value).toContain('"preset"');
  });

  it('сохраняет изменённые параметры в ресурс проекта', async () => {
    const updateSettings = vi.fn<UpdateSettingsFn>(async () => settings);
    const api = createSettingsApi({ updateSettings });
    const wrapper = await mountWithApi(SettingsPage, { api, projectId: PROJECT_ID });

    await flushPromises();

    const form = findFormBySubmitLabel(wrapper, 'Сохранить параметры');
    await form.get('input[type="number"]').setValue('30');
    await form.trigger('submit');
    await flushPromises();

    expect(updateSettings).toHaveBeenCalledTimes(1);
    expect(updateSettings.mock.calls[0]?.[0]).toBe(PROJECT_ID);
    expect(updateSettings.mock.calls[0]?.[1]).toMatchObject({ fps: 30 });
    expect(wrapper.text()).toContain('Production-параметры сохранены.');
  });

  it('не отправляет форму, если раздел настроек содержит неверный JSON', async () => {
    const updateSettings = vi.fn<UpdateSettingsFn>(async () => settings);
    const api = createSettingsApi({ updateSettings });
    const wrapper = await mountWithApi(SettingsPage, { api, projectId: PROJECT_ID });

    await flushPromises();

    const form = findFormBySubmitLabel(wrapper, 'Сохранить параметры');
    const textareas = form.findAll('textarea.settings__json');
    await textareas[0]?.setValue('{ сломанный json');
    await form.trigger('submit');
    await flushPromises();

    expect(updateSettings).not.toHaveBeenCalled();
    expect(wrapper.text()).toContain('VALIDATION_FAILED');
  });

  it('показывает доменную ошибку загрузки без stack trace', async () => {
    const api = createSettingsApi({
      settingsError: new ApiError({
        code: 'PROJECT_NOT_FOUND',
        message: 'Проект не найден.',
        status: 404,
      }),
    });
    const wrapper = await mountWithApi(SettingsPage, { api, projectId: PROJECT_ID });

    await flushPromises();

    const errorBlock = wrapper.find('[data-state="error"]');
    expect(errorBlock.exists()).toBe(true);
    expect(errorBlock.text()).toContain('PROJECT_NOT_FOUND');
    expect(errorBlock.text()).not.toContain('at ');
  });

  it('сообщает, что проект не выбран', async () => {
    const api = createSettingsApi();
    const wrapper = await mountWithApi(SettingsPage, { api, projectId: null });

    await flushPromises();

    expect(wrapper.find('[data-state="empty"]').exists()).toBe(true);
    expect(wrapper.text()).toContain('Проект не выбран');
  });
});

describe('SettingsPage: профили вывода', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('показывает пустое состояние, когда профилей нет', async () => {
    const api = createSettingsApi({ profiles: [] });
    const wrapper = await mountWithApi(SettingsPage, { api, projectId: PROJECT_ID });

    await flushPromises();

    expect(wrapper.text()).toContain('Профили вывода не настроены');
  });

  it('создаёт профиль вывода через собственный ресурс', async () => {
    const createProfile = vi.fn<CreateProfileFn>(async () => profile);
    const api = createSettingsApi({ createProfile });
    const wrapper = await mountWithApi(SettingsPage, { api, projectId: PROJECT_ID });

    await flushPromises();

    const profileForm = findFormBySubmitLabel(wrapper, 'Создать профиль');
    await profileForm.get('input[type="text"]').setValue('Новый профиль');
    await profileForm.trigger('submit');
    await flushPromises();

    expect(createProfile).toHaveBeenCalledTimes(1);
    expect(createProfile.mock.calls[0]?.[0]).toBe(PROJECT_ID);
    expect(createProfile.mock.calls[0]?.[1]).toMatchObject({ name: 'Новый профиль', role: 'adapted' });
  });

  it('архивирует профиль только после подтверждения', async () => {
    const archiveProfile = vi.fn<ArchiveProfileFn>(async () => ({ ...profile, status: 'archived' }));
    const api = createSettingsApi({ archiveProfile });
    const wrapper = await mountWithApi(SettingsPage, { api, projectId: PROJECT_ID });

    await flushPromises();

    const archiveButton = wrapper.findAll('button').find((button) => button.text() === 'В архив');
    await archiveButton?.trigger('click');
    await flushPromises();

    expect(wrapper.find('[role="dialog"]').exists()).toBe(true);
    expect(archiveProfile).not.toHaveBeenCalled();

    const confirmButton = wrapper.findAll('[role="dialog"] button')[0];
    await confirmButton?.trigger('click');
    await flushPromises();

    expect(archiveProfile).toHaveBeenCalledTimes(1);
    expect(archiveProfile.mock.calls[0]?.[1]).toBe(profile.id);
  });

  it('отменяет архивирование профиля по Escape', async () => {
    const archiveProfile = vi.fn<ArchiveProfileFn>(async () => ({ ...profile, status: 'archived' }));
    const api = createSettingsApi({ archiveProfile });
    const wrapper = await mountWithApi(SettingsPage, { api, projectId: PROJECT_ID });

    await flushPromises();

    const archiveButton = wrapper.findAll('button').find((button) => button.text() === 'В архив');
    await archiveButton?.trigger('click');
    await flushPromises();

    await wrapper.get('[role="dialog"]').trigger('keydown.esc');
    await flushPromises();

    expect(wrapper.find('[role="dialog"]').exists()).toBe(false);
    expect(archiveProfile).not.toHaveBeenCalled();
  });
});
