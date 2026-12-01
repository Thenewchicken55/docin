import { showPanel } from '@codemirror/view';
import { StateField } from '@codemirror/state';
import { getSearchQuery, searchPanelOpen } from '@codemirror/search';

export const searchFeedback = StateField.define<string>({
  create: () => '',
  update(message, transaction) {
    if (!transaction.docChanged && !transaction.effects.length) return message;
    const query = getSearchQuery(transaction.state);
    if (!searchPanelOpen(transaction.state) || !query.search) return '';
    if (!query.valid) return 'Invalid regular expression.';
    return query.getCursor(transaction.state.doc).next().done ? 'No matches found.' : '';
  },
  provide: field => showPanel.from(field, message => message ? () => {
    const dom = document.createElement('div');
    dom.className = 'cm-search-feedback';
    dom.setAttribute('role', 'status');
    dom.textContent = message;
    return { dom, top: true };
  } : null),
});
