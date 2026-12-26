import { createCategory, deleteCategory, restoreCategory, updateCategory } from './categories';
import {
  CATEGORY_COLORS,
  CATEGORY_ICON_GROUPS,
  CATEGORY_ICONS,
  filterCategoryIcons,
} from './categoryIcons';
import type {
  CategoriesState,
  CategoryIconGroup,
  ToastOptions,
  Transaction,
  TransactionType,
} from './types';
import { escapeHtml, getActiveCategories, getActiveTransactions, sanitizeColor } from './utils';

export interface CategoryManagerOptions {
  getCategories: () => CategoriesState;
  getTransactions: () => Transaction[];
  getSelectedCategoryId: () => string;
  onChange: (payload: {
    categories: CategoriesState;
    transactions?: Transaction[];
    nextSelectedCategoryId?: string;
  }) => void;
  onToast?: (message: string, options?: ToastOptions) => void;
  initialType?: TransactionType;
}

export interface MountedComponent {
  refresh: () => void;
  destroy: () => void;
}

export function mountCategoryManager(
  container: HTMLElement,
  options: CategoryManagerOptions
): MountedComponent {
  let activeType: TransactionType = options.initialType ?? 'expense';
  let formOpen = false;
  let editingId: string | null = null;
  let draftName = '';
  let draftIcon = '⭐';
  let draftColor = '#6366f1';
  let iconSearch = '';
  let iconGroup: CategoryIconGroup | 'all' = 'all';
  let formError = '';
  let deleteConfirmId: string | null = null;
  let reassignToId = '';
  let destroyed = false;

  const renderIconGrid = () => {
    const grid = container.querySelector<HTMLElement>('[data-cm-icon-grid]');
    if (!grid) return;

    const icons = filterCategoryIcons(
      iconSearch,
      iconGroup === 'all' ? undefined : iconGroup
    );

    if (icons.length === 0) {
      grid.innerHTML = '<p class="mb-muted mb-empty-grid">Іконок не знайдено</p>';
      return;
    }

    grid.innerHTML = icons
      .map(
        (opt) => `
      <button
        type="button"
        class="mb-emoji-btn ${draftIcon === opt.emoji ? 'is-selected' : ''}"
        data-pick-icon="${escapeHtml(opt.emoji)}"
        title="${escapeHtml(opt.label)}"
      >${escapeHtml(opt.emoji)}</button>`
      )
      .join('');

    grid.querySelectorAll<HTMLButtonElement>('[data-pick-icon]').forEach((btn) => {
      btn.addEventListener('click', () => {
        draftIcon = btn.dataset.pickIcon ?? '📦';
        const previewIcon = container.querySelector<HTMLElement>('[data-cm-preview-icon]');
        if (previewIcon) previewIcon.textContent = draftIcon;
        renderIconGrid();
      });
    });
  };

  const render = () => {
    if (destroyed) return;
    const catsState = options.getCategories();
    const expenseCount = getActiveCategories(catsState.expense).length;
    const incomeCount = getActiveCategories(catsState.income).length;
    const list = getActiveCategories(catsState[activeType]);
    const activeTxs = getActiveTransactions(options.getTransactions());

    container.innerHTML = `
      <div class="mb-card">
        <div class="mb-card__head">
          <div class="mb-segmented">
            <button type="button" class="mb-segmented__btn ${activeType === 'expense' ? 'is-active' : ''}" data-cm-type="expense">
              Витрати (${expenseCount})
            </button>
            <button type="button" class="mb-segmented__btn ${activeType === 'income' ? 'is-active' : ''}" data-cm-type="income">
              Доходи (${incomeCount})
            </button>
          </div>
          <button type="button" class="mb-btn mb-btn--primary" data-cm-new>
            + Нова категорія
          </button>
        </div>

        ${
          formOpen
            ? `
          <div class="mb-cm-form">
            <div class="mb-card__head">
              <strong class="mb-subtitle">${editingId ? 'Редагування категорії' : 'Нова категорія'}</strong>
              <div class="mb-cm-preview">
                <span class="mb-cat-badge" data-cm-preview-badge style="background:${sanitizeColor(draftColor)}22;border-color:${sanitizeColor(draftColor)}">
                  <span data-cm-preview-icon>${escapeHtml(draftIcon)}</span>
                </span>
                <span data-cm-preview-name>${escapeHtml(draftName || 'Назва категорії')}</span>
              </div>
            </div>

            <input
              class="mb-input"
              data-cm-name
              maxlength="40"
              placeholder="Наприклад: Кава, Авто, Підписки..."
              value="${escapeHtml(draftName)}"
            />
            ${formError ? `<div class="mb-error">${escapeHtml(formError)}</div>` : ''}

            <div class="mb-field">
              <span class="mb-field__label">Колір</span>
              <div class="mb-colors">
                ${CATEGORY_COLORS.map(
                  (hex) => `
                  <button
                    type="button"
                    class="mb-color-dot ${draftColor === hex ? 'is-selected' : ''}"
                    data-cm-color="${hex}"
                    style="background:${hex}"
                    aria-label="${hex}"
                  ></button>`
                ).join('')}
                <input type="color" class="mb-color-custom" data-cm-color-custom value="${sanitizeColor(draftColor)}" />
              </div>
            </div>

            <div class="mb-field">
              <div class="mb-icon-toolbar">
                <span class="mb-field__label">Іконки (${CATEGORY_ICONS.length})</span>
                <input
                  class="mb-input mb-input--compact"
                  data-cm-icon-search
                  placeholder="Пошук: кава, авто, дім..."
                  value="${escapeHtml(iconSearch)}"
                />
              </div>
              <div class="mb-chips">
                <button type="button" class="mb-chip ${iconGroup === 'all' ? 'is-active' : ''}" data-cm-igroup="all">Усі</button>
                ${(Object.entries(CATEGORY_ICON_GROUPS) as Array<[CategoryIconGroup, string]>)
                  .map(
                    ([key, label]) => `
                  <button type="button" class="mb-chip ${iconGroup === key ? 'is-active' : ''}" data-cm-igroup="${key}">
                    ${escapeHtml(label)}
                  </button>`
                  )
                  .join('')}
              </div>
              <div class="mb-emoji-grid" data-cm-icon-grid></div>
            </div>

            <div class="mb-row-end">
              <button type="button" class="mb-btn mb-btn--ghost" data-cm-cancel>Скасувати</button>
              <button type="button" class="mb-btn mb-btn--primary" data-cm-save>
                ${editingId ? 'Зберегти зміни' : 'Додати категорію'}
              </button>
            </div>
          </div>`
            : ''
        }

        <div class="mb-cm-list">
          ${list
            .map((cat) => {
              const txCount = activeTxs.filter(
                (t) => t.type === activeType && t.categoryId === cat.id
              ).length;
              const isDeleting = deleteConfirmId === cat.id;
              const others = list.filter((c) => c.id !== cat.id);
              const safeColor = sanitizeColor(cat.color);

              return `
              <div class="mb-cm-item">
                <div class="mb-cm-item__row">
                  <div class="mb-cm-item__info">
                    <span class="mb-cat-badge" style="background:${safeColor}22;border-color:${safeColor}">
                      ${escapeHtml(cat.icon)}
                    </span>
                    <div class="mb-min-0">
                      <div class="mb-cm-item__name">${escapeHtml(cat.name)}</div>
                      <div class="mb-muted">${txCount} операцій</div>
                    </div>
                  </div>
                  <div class="mb-row-actions">
                    <button type="button" class="mb-btn mb-btn--sm mb-btn--ghost" data-cm-edit="${escapeHtml(cat.id)}">
                      Редагувати
                    </button>
                    <button
                      type="button"
                      class="mb-btn mb-btn--sm mb-btn--danger"
                      data-cm-del="${escapeHtml(cat.id)}"
                      ${list.length <= 1 ? 'disabled' : ''}
                    >
                      Видалити
                    </button>
                  </div>
                </div>
                ${
                  isDeleting
                    ? `
                  <div class="mb-cm-confirm">
                    <label class="mb-cm-confirm__label">
                      <span>Перенести операції у:</span>
                      <select class="mb-select" data-cm-reassign>
                        <option value="">Залишити як історію</option>
                        ${others
                          .map(
                            (o) =>
                              `<option value="${escapeHtml(o.id)}" ${reassignToId === o.id ? 'selected' : ''}>${escapeHtml(o.icon)} ${escapeHtml(o.name)}</option>`
                          )
                          .join('')}
                      </select>
                    </label>
                    <div class="mb-row-actions">
                      <button type="button" class="mb-btn mb-btn--sm mb-btn--ghost" data-cm-del-cancel>Ні</button>
                      <button type="button" class="mb-btn mb-btn--sm mb-btn--danger-solid" data-cm-del-confirm>Підтвердити</button>
                    </div>
                  </div>`
                    : ''
                }
              </div>`;
            })
            .join('')}
        </div>
      </div>
    `;

    renderIconGrid();
    bindEvents();
  };

  const bindEvents = () => {
    container.querySelectorAll<HTMLButtonElement>('[data-cm-type]').forEach((btn) => {
      btn.addEventListener('click', () => {
        activeType = btn.dataset.cmType === 'income' ? 'income' : 'expense';
        formOpen = false;
        editingId = null;
        deleteConfirmId = null;
        formError = '';
        render();
      });
    });

    container.querySelector('[data-cm-new]')?.addEventListener('click', () => {
      formOpen = true;
      editingId = null;
      deleteConfirmId = null;
      draftName = '';
      draftIcon = activeType === 'income' ? '💰' : '⭐';
      draftColor = activeType === 'income' ? '#10b981' : '#6366f1';
      formError = '';
      render();
      container.querySelector<HTMLInputElement>('[data-cm-name]')?.focus();
    });

    if (formOpen) {
      container.querySelector<HTMLInputElement>('[data-cm-name]')?.addEventListener('input', (e) => {
        draftName = (e.target as HTMLInputElement).value;
        const previewName = container.querySelector<HTMLElement>('[data-cm-preview-name]');
        if (previewName) previewName.textContent = draftName || 'Назва категорії';
      });

      const applyColor = (hex: string) => {
        draftColor = sanitizeColor(hex, draftColor);
        const badge = container.querySelector<HTMLElement>('[data-cm-preview-badge]');
        if (badge) {
          badge.style.background = `${draftColor}22`;
          badge.style.borderColor = draftColor;
        }
        const customInput = container.querySelector<HTMLInputElement>('[data-cm-color-custom]');
        if (customInput) customInput.value = draftColor;
        container.querySelectorAll<HTMLButtonElement>('[data-cm-color]').forEach((b) => {
          b.classList.toggle('is-selected', b.dataset.cmColor === draftColor);
        });
      };

      container.querySelectorAll<HTMLButtonElement>('[data-cm-color]').forEach((btn) => {
        btn.addEventListener('click', () => applyColor(btn.dataset.cmColor ?? draftColor));
      });

      container
        .querySelector<HTMLInputElement>('[data-cm-color-custom]')
        ?.addEventListener('input', (e) => {
          applyColor((e.target as HTMLInputElement).value);
        });

      container
        .querySelector<HTMLInputElement>('[data-cm-icon-search]')
        ?.addEventListener('input', (e) => {
          iconSearch = (e.target as HTMLInputElement).value;
          renderIconGrid();
        });

      container.querySelectorAll<HTMLButtonElement>('[data-cm-igroup]').forEach((btn) => {
        btn.addEventListener('click', () => {
          iconGroup = (btn.dataset.cmIgroup as CategoryIconGroup | 'all') ?? 'all';
          render();
        });
      });

      container.querySelector('[data-cm-cancel]')?.addEventListener('click', () => {
        formOpen = false;
        editingId = null;
        formError = '';
        render();
      });

      container.querySelector('[data-cm-save]')?.addEventListener('click', () => {
        if (editingId) {
          const result = updateCategory(
            options.getCategories(),
            activeType,
            editingId,
            { name: draftName, icon: draftIcon, color: draftColor },
            options.getTransactions()
          );
          if (!result.ok) {
            formError = result.error ?? 'Помилка оновлення категорії.';
            render();
            return;
          }
          options.onChange({
            categories: result.categories,
            transactions: result.transactions,
          });
          options.onToast?.(`Категорію «${result.category?.name}» оновлено`, { icon: '✏️' });
        } else {
          const result = createCategory(options.getCategories(), activeType, {
            name: draftName,
            icon: draftIcon,
            color: draftColor,
          });
          if (!result.ok) {
            formError = result.error ?? 'Помилка створення категорії.';
            render();
            return;
          }
          options.onChange({ categories: result.categories });
          options.onToast?.(`Створено категорію «${result.category?.name}»`, {
            icon: result.category?.icon,
          });
        }
        formOpen = false;
        editingId = null;
        formError = '';
        render();
      });
    }

    container.querySelectorAll<HTMLButtonElement>('[data-cm-edit]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const cat = getActiveCategories(options.getCategories()[activeType]).find(
          (c) => c.id === btn.dataset.cmEdit
        );
        if (!cat) return;
        formOpen = true;
        editingId = cat.id;
        deleteConfirmId = null;
        draftName = cat.name;
        draftIcon = cat.icon;
        draftColor = cat.color;
        formError = '';
        render();
      });
    });

    container.querySelectorAll<HTMLButtonElement>('[data-cm-del]').forEach((btn) => {
      btn.addEventListener('click', () => {
        deleteConfirmId = btn.dataset.cmDel ?? null;
        reassignToId = '';
        render();
      });
    });

    container
      .querySelector<HTMLSelectElement>('[data-cm-reassign]')
      ?.addEventListener('change', (e) => {
        reassignToId = (e.target as HTMLSelectElement).value;
      });

    container.querySelector('[data-cm-del-cancel]')?.addEventListener('click', () => {
      deleteConfirmId = null;
      reassignToId = '';
      render();
    });

    container.querySelector('[data-cm-del-confirm]')?.addEventListener('click', () => {
      if (!deleteConfirmId) return;
      const targetId = deleteConfirmId;
      const targetType = activeType;
      const result = deleteCategory(options.getCategories(), targetType, targetId, {
        transactions: options.getTransactions(),
        reassignToCategoryId: reassignToId || undefined,
        selectedCategoryId: options.getSelectedCategoryId(),
      });
      if (!result.ok) {
        options.onToast?.(result.error ?? 'Не вдалося видалити категорію.', { icon: '⚠️' });
        return;
      }

      deleteConfirmId = null;
      const reassigned = Boolean(reassignToId);
      reassignToId = '';

      options.onChange({
        categories: result.categories,
        transactions: result.transactions,
        nextSelectedCategoryId: result.nextSelectedCategoryId,
      });

      options.onToast?.(`Видалено «${result.category?.name}»`, {
        icon: '🗑️',
        duration: 5000,
        action: reassigned
          ? undefined
          : {
              label: 'Скасувати',
              onClick: () => {
                const restored = restoreCategory(options.getCategories(), targetType, targetId);
                if (restored.ok) {
                  options.onChange({ categories: restored.categories });
                  render();
                }
              },
            },
      });
      render();
    });
  };

  render();

  return {
    refresh: render,
    destroy: () => {
      destroyed = true;
      container.innerHTML = '';
    },
  };
}