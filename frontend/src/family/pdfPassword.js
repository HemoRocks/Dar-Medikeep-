/**
 * FAMILY: ask for the password of a locked clinic PDF.
 *
 * The server first tries the patient's birth date (DDMMYYYY). When that does
 * not open the file it answers PDF_PASSWORD_REQUIRED, or PDF_PASSWORD_WRONG
 * after a wrong typed password, and the upload code calls
 * askPdfPasswordFor() to get one from the person.
 *
 * A plain <dialog> is used so this works from the API layer, outside React.
 * Several locked files uploaded together are asked about one at a time.
 */
import i18n from 'i18next';

const REQUIRED = 'PDF_PASSWORD_REQUIRED';
const WRONG = 'PDF_PASSWORD_WRONG';

let queue = Promise.resolve();

const say = (key, options) => i18n.t(`family:pdfPassword.${key}`, options);

function showDialog(fileName, wasWrong) {
  return new Promise(resolve => {
    const dialog = document.createElement('dialog');
    dialog.className = 'dar-pdf-password';
    dialog.setAttribute('dir', i18n.dir?.() || 'ltr');
    dialog.setAttribute('aria-labelledby', 'dar-pdf-password-title');

    const form = document.createElement('form');
    form.method = 'dialog';

    const title = document.createElement('h2');
    title.id = 'dar-pdf-password-title';
    title.textContent = say('title');

    const body = document.createElement('p');
    body.textContent = say('body', { name: fileName || 'PDF' });

    const label = document.createElement('label');
    label.textContent = say('label');
    const input = document.createElement('input');
    input.type = 'password';
    input.autocomplete = 'off';
    input.required = true;
    label.appendChild(input);

    const error = document.createElement('p');
    error.className = 'dar-pdf-password-error';
    error.setAttribute('role', 'alert');
    error.textContent = wasWrong ? say('wrong') : '';
    error.hidden = !wasWrong;

    const actions = document.createElement('div');
    actions.className = 'dar-pdf-password-actions';
    const cancel = document.createElement('button');
    cancel.type = 'button';
    cancel.className = 'dar-pdf-password-cancel';
    cancel.textContent = say('cancel');
    const submit = document.createElement('button');
    submit.type = 'submit';
    submit.className = 'dar-pdf-password-open';
    submit.textContent = say('open');
    actions.append(cancel, submit);

    form.append(title, body, label, error, actions);
    dialog.appendChild(form);
    document.body.appendChild(dialog);

    let answer = null;
    const finish = () => {
      dialog.remove();
      resolve(answer);
    };
    form.addEventListener('submit', () => {
      answer = input.value;
    });
    cancel.addEventListener('click', () => dialog.close());
    dialog.addEventListener('close', finish, { once: true });

    dialog.showModal();
    input.focus();
  });
}

/**
 * Returns the typed password, or null when the error is not about a locked
 * PDF or the person cancels.
 */
export function askPdfPasswordFor(error, fileName) {
  const code = error?.errorCode;
  if (code !== REQUIRED && code !== WRONG) return Promise.resolve(null);
  const next = queue.then(() => showDialog(fileName, code === WRONG));
  queue = next.catch(() => null);
  return next;
}
