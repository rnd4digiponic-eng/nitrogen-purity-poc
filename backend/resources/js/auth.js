// Progressive enhancement: retain the normal Laravel POST, CSRF and validation.
const form = document.querySelector('[data-login-form]');
if (form) {
    const password = form.querySelector('[name=password]');
    const toggle = form.querySelector('[data-password-toggle]');
    const submit = form.querySelector('[data-login-submit]');
    const spinner = form.querySelector('[data-login-spinner]');
    const label = form.querySelector('[data-login-label]');
    let submitting = false;

    const reveal = visible => {
        password.type = visible ? 'text' : 'password';
        toggle.title = visible ? 'Sembunyikan sandi' : 'Tampilkan sandi';
        toggle.setAttribute('aria-label', toggle.title);
        toggle.setAttribute('aria-pressed', String(visible));
        toggle.querySelector('[data-password-hidden]').hidden = visible;
        toggle.querySelector('[data-password-visible]').hidden = !visible;
    };
    const reset = () => {
        submitting = false;
        submit.disabled = false;
        spinner.hidden = true;
        label.textContent = 'Masuk';
        form.removeAttribute('aria-busy');
        reveal(false);
    };
    reset();
    toggle.hidden = false;
    toggle.addEventListener('click', () => reveal(password.type === 'password'));
    form.addEventListener('submit', event => {
        if (submitting) {
            event.preventDefault();
            return;
        }
        if (event.defaultPrevented || !form.checkValidity()) return;
        submitting = true;
        reveal(false);
        form.setAttribute('aria-busy', 'true');
        submit.disabled = true;
        spinner.hidden = false;
        label.textContent = 'Memproses...';
    });
    // Restore controls when returning with Back/Forward (including bfcache).
    window.addEventListener('pageshow', reset);
}
