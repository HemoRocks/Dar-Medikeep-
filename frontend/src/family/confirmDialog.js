/**
 * FAMILY: the app's own "are you sure?" dialog, in place of the browser's
 * window.confirm() (which looks foreign, cannot be styled or translated, and
 * on phones shows the site address in the title).
 *
 *   if (!(await confirmDialog(t('...')))) return;
 *
 * A plain <dialog> so it works from hooks and services outside React. It uses
 * the same look as the PDF password dialog (.dar-pdf-password in dar.css).
 */
import i18n from 'i18next';

let queue = Promise.resolve();

const t = (key, fallback) => i18n.t(`family:confirm.${key}`, fallback);

function show(message, { title, okLabel, cancelLabel, danger = true } = {}) {
  return new Promise(resolve => {
    const dialog = document.createElement('dialog');
    dialog.className = 'dar-pdf-password dar-confirm';
    dialog.setAttribute('dir', i18n.dir?.() || 'ltr');
    dialog.setAttribute('aria-labelledby', 'dar-confirm-title');
    dialog.setAttribute('aria-describedby', 'dar-confirm-body');

    const form = document.createElement('form');
    form.method = 'dialog';

    const heading = document.createElement('h2');
    heading.id = 'dar-confirm-title';
    heading.textContent = title || t('title', 'Please confirm');

    const body = document.createElement('p');
    body.id = 'dar-confirm-body';
    body.textContent = String(message ?? '');

    const actions = document.createElement('div');
    actions.className = 'dar-pdf-password-actions';
    const cancel = document.createElement('button');
    cancel.type = 'button';
    cancel.className = 'dar-pdf-password-cancel';
    cancel.textContent = cancelLabel || t('cancel', 'Cancel');
    const ok = document.createElement('button');
    ok.type = 'submit';
    ok.className = danger
      ? 'dar-pdf-password-open dar-confirm-danger'
      : 'dar-pdf-password-open';
    ok.textContent = okLabel || t('ok', 'Yes');
    actions.append(cancel, ok);

    form.append(heading, body, actions);
    dialog.appendChild(form);
    document.body.appendChild(dialog);

    let answer = false;
    form.addEventListener('submit', () => {
      answer = true;
    });
    cancel.addEventListener('click', () => dialog.close());
    dialog.addEventListener(
      'close',
      () => {
        dialog.remove();
        resolve(answer);
      },
      { once: true }
    );

    dialog.showModal();
    cancel.focus();
  });
}

/** Resolves true when the person confirms, false when they cancel. */
export function confirmDialog(message, options) {
  // Unit tests (jsdom) stub window.confirm; keep that working there.
  if (import.meta.env?.MODE === 'test') {
    return Promise.resolve(window.confirm(message));
  }
  const next = queue.then(() => show(message, options));
  queue = next.catch(() => false);
  return next;
}

export default confirmDialog;
