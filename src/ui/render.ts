import './features.css';
import { mountCategoryManager } from './CategoryManager';
import { mountReceiptScanner } from './ReceiptScanner';
import type { ReceiptCategoryRule } from './types';

const RULES_STORAGE_KEY = 'mybudget_receipt_rules_v1';

const loadRules = (): ReceiptCategoryRule[] => {
  try {
    return JSON.parse(localStorage.getItem(RULES_STORAGE_KEY) || '[]');
  } catch {
    return [];
  }
};

const saveRule = (rule: ReceiptCategoryRule) => {
  const next = [rule, ...loadRules().filter((r) => r.keyword !== rule.keyword)].slice(0, 100);
  localStorage.setItem(RULES_STORAGE_KEY, JSON.stringify(next));
};

// У вкладці 'add'
const scanner = mountReceiptScanner(scannerHostEl, {
  getCategories: () => state.categories,
  getTransactions: () => state.transactions,
  getCurrency: () => state.currency,
  getCustomRules: loadRules,
  onRuleLearned: saveRule,
  onSaveTransactions: (created) => {
    state.transactions = [...created, ...state.transactions];
    saveLocalAndMarkDirty();
    renderApp();
  },
  onToast: showToast,
});

// У вкладці 'settings'
const categoryManager = mountCategoryManager(categoryManagerHostEl, {
  getCategories: () => state.categories,
  getTransactions: () => state.transactions,
  getSelectedCategoryId: () => state.selectedCategoryId,
  onChange: ({ categories, transactions, nextSelectedCategoryId }) => {
    state.categories = categories;
    if (transactions) state.transactions = transactions;
    if (nextSelectedCategoryId) state.selectedCategoryId = nextSelectedCategoryId;
    saveLocalAndMarkDirty();
    scanner.refresh();
    renderApp();
  },
  onToast: showToast,
});