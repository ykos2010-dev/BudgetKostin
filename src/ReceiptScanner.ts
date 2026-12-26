import { createTesseractOcrProvider, type OcrProgress } from './ocr';
import { buildTransactionsFromReceipt, parseReceiptText, scanReceiptFile } from './receiptScanner';
import type {
  CategoriesState,
  ParsedReceipt,
  ReceiptCategoryRule,
  ReceiptSplitMode,
  ToastOptions,
  Transaction,
} from './types';
import { escapeHtml, formatMoney, getActiveCategories, parseDecimal, round2 } from './utils';

export interface ReceiptScannerOptions {
  getCategories: () => CategoriesState;
  getTransactions: () => Transaction[];
  getCurrency: () => string;
  getCustomRules?: () => ReceiptCategoryRule[];
  onRuleLearned?: (rule: ReceiptCategoryRule) => void;
  onSaveTransactions: (created: Transaction[], skippedDuplicates: number) => void;
  onToast?: (message: string, options?: ToastOptions) => void;
}

export interface MountedComponent {
  refresh: () => void;
  destroy: () => void;
}

function confidenceBadge(confidence: 'high' | 'medium' | 'low'): string {
  if (confidence === 'high') {
    return '<span class="mb-badge mb-badge--high">Точно</span>';
  }
  if (confidence === 'medium') {
    return '<span class="mb-badge mb-badge--medium">Схоже</span>';
  }
  return '<span class="mb-badge mb-badge--low">Перевірте</span>';
}

export function mountReceiptScanner(
  container: HTMLElement,
  options: ReceiptScannerOptions
): MountedComponent {
  let receipt: ParsedReceipt | null = null;
  let splitMode: ReceiptSplitMode = 'byCategory';
  let showManualText = false;
  let rawText = '';
  let scanning = false;
  let ocrProgress: OcrProgress | null = null;
  let destroyed = false;

  const getExpenseCategories = () => getActiveCategories(options.getCategories().expense);

  const countTransactionsToCreate = (): number => {
    if (!receipt) return 0;
    const { created } = buildTransactionsFromReceipt(receipt, options.getCategories(), {
      mode: splitMode,
      existingTransactions: options.getTransactions(),
    });
    return created.length;
  };

  const updateSummaryOnly = () => {
    if (!receipt) return;
    receipt.subtotal = round2(
      receipt.items.reduce((sum, item) => sum + (Number(item.total) || 0), 0)
    );
    const sumEl = container.querySelector<HTMLElement>('[data-rcp-sum]');
    const countEl = container.querySelector<HTMLElement>('[data-rcp-tx-count]');
    const saveBtn = container.querySelector<HTMLButtonElement>('[data-rcp-save]');
    const txCount = countTransactionsToCreate();

    if (sumEl) {
      sumEl.textContent = `${formatMoney(receipt.subtotal)} ${options.getCurrency()}`;
    }
    if (countEl) {
      countEl.textContent = `Буде створено транзакцій: ${txCount}`;
    }
    if (saveBtn) {
      saveBtn.disabled = txCount === 0;
    }
  };

  const handleScanFile = async (file: File) => {
    scanning = true;
    ocrProgress = { progress: 0, status: 'Запуск OCR...' };
    render();

    const provider = createTesseractOcrProvider((info) => {
      if (destroyed) return;
      ocrProgress = info;
      const bar = container.querySelector<HTMLElement>('[data-rcp-progress-bar]');
      const label = container.querySelector<HTMLElement>('[data-rcp-progress-label]');
      const pct = container.querySelector<HTMLElement>('[data-rcp-progress-pct]');
      if (bar) bar.style.width = `${info.progress}%`;
      if (label) label.textContent = info.status;
      if (pct) pct.textContent = `${info.progress}%`;
    });

    try {
      const parsed = await scanReceiptFile(file, provider, options.getCategories(), {
        customRules: options.getCustomRules?.(),
      });
      if (destroyed) return;
      receipt = parsed;
      rawText = parsed.rawText;
      options.onToast?.(`Розпізнано позицій: ${parsed.items.length}`, { icon: '🧾' });
    } catch {
      if (destroyed) return;
      options.onToast?.('Не вдалося розпізнати чек. Спробуйте чіткіше фото або текст вручну.', {
        icon: '⚠️',
      });
    } finally {
      if (!destroyed) {
        scanning = false;
        ocrProgress = null;
        render();
      }
    }
  };

  const render = () => {
    if (destroyed) return;
    const expenseCats = getExpenseCategories();
    const currency = options.getCurrency();
    const txCount = countTransactionsToCreate();

    container.innerHTML = `
      <div class="mb-card">
        <div class="mb-card__head">
          <div>
            <h3 class="mb-title">Сканер чеків</h3>
            <p class="mb-muted">Локальне розпізнавання (tesseract.js: UKR + ENG) з авторозподілом за категоріями</p>
          </div>
          <button type="button" class="mb-btn mb-btn--ghost" data-rcp-toggle-text>
            ${showManualText ? 'Сховати текст' : 'Вставити текст'}
          </button>
        </div>

        <div class="mb-scanner-actions">
          <label class="mb-btn mb-btn--primary ${scanning ? 'mb-is-disabled' : ''}">
            📷 ${scanning ? 'Розпізнавання...' : 'Сканувати / обрати фото чека'}
            <input type="file" accept="image/*" capture="environment" data-rcp-file ${scanning ? 'disabled' : ''} hidden />
          </label>
        </div>

        ${
          scanning && ocrProgress
            ? `
          <div class="mb-progress">
            <div class="mb-progress__meta">
              <span data-rcp-progress-label>${escapeHtml(ocrProgress.status)}</span>
              <span data-rcp-progress-pct class="mb-tabular">${ocrProgress.progress}%</span>
            </div>
            <div class="mb-progress__track">
              <div data-rcp-progress-bar class="mb-progress__bar" style="width:${ocrProgress.progress}%"></div>
            </div>
          </div>`
            : ''
        }

        ${
          showManualText
            ? `
          <div class="mb-manual-text">
            <textarea class="mb-textarea" rows="5" data-rcp-raw placeholder="Вставте текст чека...">${escapeHtml(rawText)}</textarea>
            <div class="mb-row-end">
              <button type="button" class="mb-btn mb-btn--secondary" data-rcp-parse-text>
                Розібрати текст
              </button>
            </div>
          </div>`
            : ''
        }
      </div>

      ${
        receipt
          ? `
        <div class="mb-card">
          <div class="mb-grid-3">
            <label class="mb-field">
              <span class="mb-field__label">Магазин</span>
              <input class="mb-input" data-rcp-store value="${escapeHtml(receipt.storeName)}" />
            </label>
            <label class="mb-field">
              <span class="mb-field__label">Дата</span>
              <input class="mb-input" type="date" data-rcp-date value="${escapeHtml(receipt.date)}" />
            </label>
            <div class="mb-field">
              <span class="mb-field__label">Режим збереження</span>
              <div class="mb-segmented">
                <button type="button" class="mb-segmented__btn ${splitMode === 'byCategory' ? 'is-active' : ''}" data-rcp-mode="byCategory">
                  За категоріями
                </button>
                <button type="button" class="mb-segmented__btn ${splitMode === 'perItem' ? 'is-active' : ''}" data-rcp-mode="perItem">
                  По позиціях
                </button>
              </div>
            </div>
          </div>

          ${
            receipt.warnings.length
              ? `<div class="mb-warning">⚠️ ${escapeHtml(receipt.warnings.join(' '))}</div>`
              : ''
          }

          <div class="mb-list-head">
            <span class="mb-muted">Позиції чека (${receipt.items.length})</span>
            <button type="button" class="mb-link-btn" data-rcp-add-item>+ Додати позицію</button>
          </div>

          <div class="mb-rcp-items">
            ${receipt.items
              .map(
                (item, idx) => `
              <div class="mb-rcp-item">
                <div class="mb-rcp-item__name">
                  <input class="mb-input mb-input--flat" data-item-name="${idx}" value="${escapeHtml(item.name)}" placeholder="Назва товару" />
                  ${confidenceBadge(item.confidence)}
                </div>
                <input class="mb-input mb-input--num mb-tabular" type="number" step="0.01" min="0" data-item-total="${idx}" value="${item.total.toFixed(2)}" />
                <select class="mb-select" data-item-cat="${idx}">
                  ${expenseCats
                    .map(
                      (c) =>
                        `<option value="${escapeHtml(c.id)}" ${c.id === item.categoryId ? 'selected' : ''}>${escapeHtml(c.icon)} ${escapeHtml(c.name)}</option>`
                    )
                    .join('')}
                </select>
                <button type="button" class="mb-icon-btn" data-item-del="${idx}" aria-label="Видалити позицію">✕</button>
              </div>`
              )
              .join('')}
          </div>

          <div class="mb-rcp-footer">
            <div>
              <div class="mb-rcp-total">
                Разом: <strong data-rcp-sum class="mb-tabular">${formatMoney(receipt.subtotal)} ${escapeHtml(currency)}</strong>
              </div>
              <div class="mb-muted" data-rcp-tx-count>Буде створено транзакцій: ${txCount}</div>
            </div>
            <div class="mb-row-actions">
              <button type="button" class="mb-btn mb-btn--ghost" data-rcp-clear>Очистити</button>
              <button type="button" class="mb-btn mb-btn--primary" data-rcp-save ${txCount === 0 ? 'disabled' : ''}>
                Зберегти витрати
              </button>
            </div>
          </div>
        </div>`
          : ''
      }
    `;

    bindEvents();
  };

  const bindEvents = () => {
    container.querySelector<HTMLInputElement>('[data-rcp-file]')?.addEventListener('change', (e) => {
      const file = (e.target as HTMLInputElement).files?.[0];
      if (file) void handleScanFile(file);
    });

    container.querySelector('[data-rcp-toggle-text]')?.addEventListener('click', () => {
      showManualText = !showManualText;
      render();
    });

    container.querySelector<HTMLTextAreaElement>('[data-rcp-raw]')?.addEventListener('input', (e) => {
      rawText = (e.target as HTMLTextAreaElement).value;
    });

    container.querySelector('[data-rcp-parse-text]')?.addEventListener('click', () => {
      if (!rawText.trim()) {
        options.onToast?.('Вставте текст чека перед розбором.', { icon: 'ℹ️' });
        return;
      }
      receipt = parseReceiptText(rawText, options.getCategories(), {
        customRules: options.getCustomRules?.(),
      });
      render();
    });

    if (!receipt) return;
    const currentReceipt = receipt;

    container.querySelector<HTMLInputElement>('[data-rcp-store]')?.addEventListener('input', (e) => {
      currentReceipt.storeName = (e.target as HTMLInputElement).value;
    });

    container.querySelector<HTMLInputElement>('[data-rcp-date]')?.addEventListener('change', (e) => {
      currentReceipt.date = (e.target as HTMLInputElement).value;
    });

    container.querySelectorAll<HTMLButtonElement>('[data-rcp-mode]').forEach((btn) => {
      btn.addEventListener('click', () => {
        splitMode = btn.dataset.rcpMode === 'perItem' ? 'perItem' : 'byCategory';
        render();
      });
    });

    container.querySelectorAll<HTMLInputElement>('[data-item-name]').forEach((el) => {
      el.addEventListener('input', () => {
        const idx = Number(el.dataset.itemName);
        if (currentReceipt.items[idx]) currentReceipt.items[idx].name = el.value;
      });
    });

    container.querySelectorAll<HTMLInputElement>('[data-item-total]').forEach((el) => {
      el.addEventListener('input', () => {
        const idx = Number(el.dataset.itemTotal);
        const parsed = parseDecimal(el.value);
        if (currentReceipt.items[idx]) {
          currentReceipt.items[idx].total =
            Number.isFinite(parsed) && parsed > 0 ? round2(parsed) : 0;
          updateSummaryOnly();
        }
      });
    });

    const expenseCats = getExpenseCategories();
    container.querySelectorAll<HTMLSelectElement>('[data-item-cat]').forEach((el) => {
      el.addEventListener('change', () => {
        const idx = Number(el.dataset.itemCat);
        const item = currentReceipt.items[idx];
        const cat = expenseCats.find((c) => c.id === el.value);
        if (!item || !cat) return;
        item.categoryId = cat.id;
        item.categoryName = cat.name;
        item.confidence = 'high';
        if (item.name.trim().length >= 3) {
          options.onRuleLearned?.({
            keyword: item.name.trim().toLowerCase(),
            categoryId: cat.id,
            categoryName: cat.name,
          });
        }
        updateSummaryOnly();
      });
    });

    container.querySelectorAll<HTMLButtonElement>('[data-item-del]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const idx = Number(btn.dataset.itemDel);
        currentReceipt.items.splice(idx, 1);
        currentReceipt.subtotal = round2(
          currentReceipt.items.reduce((sum, item) => sum + item.total, 0)
        );
        render();
      });
    });

    container.querySelector('[data-rcp-add-item]')?.addEventListener('click', () => {
      const fallback = expenseCats[0];
      currentReceipt.items.push({
        id: `rcp_manual_${Date.now()}`,
        name: '',
        quantity: 1,
        unitPrice: 0,
        total: 0,
        categoryId: fallback?.id ?? null,
        categoryName: fallback?.name ?? 'Інше',
        confidence: 'high',
      });
      render();
    });

    container.querySelector('[data-rcp-clear]')?.addEventListener('click', () => {
      receipt = null;
      render();
    });

    container.querySelector('[data-rcp-save]')?.addEventListener('click', () => {
      const { created, skippedDuplicates } = buildTransactionsFromReceipt(
        currentReceipt,
        options.getCategories(),
        {
          mode: splitMode,
          existingTransactions: options.getTransactions(),
        }
      );
      if (created.length === 0) {
        options.onToast?.(
          skippedDuplicates > 0
            ? 'Усі позиції з цього чека вже були збережені раніше.'
            : 'Додайте хоча б одну позицію з сумою більше 0.',
          { icon: 'ℹ️' }
        );
        return;
      }
      options.onSaveTransactions(created, skippedDuplicates);
      options.onToast?.(
        skippedDuplicates > 0
          ? `Додано витрат: ${created.length} (пропущено дублів: ${skippedDuplicates})`
          : `Додано витрат: ${created.length}`,
        { icon: '✅' }
      );
      receipt = null;
      rawText = '';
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