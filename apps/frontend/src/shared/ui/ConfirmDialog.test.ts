/**
 * Тесты диалога подтверждения необратимого действия.
 *
 * Диалог закрывает каноническую замену, удаление чернового эпизода, удаление
 * сцены и архивирование проекта. Проверяются фокус на кнопке подтверждения,
 * закрытие по Escape и блокировка кнопок во время выполнения действия.
 */
import { describe, expect, it } from 'vitest';
import { mount } from '@vue/test-utils';

import ConfirmDialog from './ConfirmDialog.vue';

describe('ConfirmDialog', () => {
  it('устанавливает фокус на кнопке подтверждения', async () => {
    const wrapper = mount(ConfirmDialog, {
      attachTo: document.body,
      props: { title: 'Заменить материал', description: 'Старая версия останется в журнале.' },
    });

    await wrapper.vm.$nextTick();

    const confirmButton = wrapper.get('.confirm__actions button');
    expect(document.activeElement).toBe(confirmButton.element);
  });

  it('подтверждает действие по клику', async () => {
    const wrapper = mount(ConfirmDialog, {
      props: { title: 'Удалить сцену', description: 'Сцена будет удалена безвозвратно.' },
    });

    await wrapper.get('.confirm__actions button').trigger('click');

    expect(wrapper.emitted('confirm')).toHaveLength(1);
    expect(wrapper.emitted('cancel')).toBeUndefined();
  });

  it('отменяет действие по Escape', async () => {
    const wrapper = mount(ConfirmDialog, {
      props: { title: 'Архивировать проект', description: 'Проект станет доступен только для чтения.' },
    });

    await wrapper.get('[role="dialog"]').trigger('keydown.esc');

    expect(wrapper.emitted('cancel')).toHaveLength(1);
    expect(wrapper.emitted('confirm')).toBeUndefined();
  });

  it('отменяет действие по кнопке отмены', async () => {
    const wrapper = mount(ConfirmDialog, {
      props: { title: 'Удалить эпизод', description: 'Черновик будет удалён.' },
    });

    const buttons = wrapper.findAll('.confirm__actions button');
    await buttons[1]?.trigger('click');

    expect(wrapper.emitted('cancel')).toHaveLength(1);
  });

  it('блокирует кнопки во время выполнения действия', () => {
    const wrapper = mount(ConfirmDialog, {
      props: { title: 'Удалить сцену', description: 'Сцена будет удалена.', busy: true },
    });

    for (const button of wrapper.findAll('.confirm__actions button')) {
      expect(button.attributes('disabled')).toBeDefined();
    }
    expect(wrapper.get('.confirm__actions button').text()).toContain('Выполняю');
  });

  it('связывает заголовок с диалогом через aria-labelledby', () => {
    const wrapper = mount(ConfirmDialog, {
      props: { title: 'Заменить материал', description: 'Описание действия.' },
    });

    const labelledBy = wrapper.get('[role="dialog"]').attributes('aria-labelledby');
    expect(labelledBy).toBeDefined();
    expect(wrapper.get(`#${labelledBy ?? ''}`).text()).toBe('Заменить материал');
  });

  it('подсвечивает опасное действие отдельным стилем', () => {
    const wrapper = mount(ConfirmDialog, {
      props: { title: 'Удалить сцену', description: 'Описание.', danger: true },
    });

    expect(wrapper.get('.confirm__actions button').classes()).toContain('studio-button--danger');
  });
});
