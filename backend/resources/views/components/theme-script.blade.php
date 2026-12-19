{{-- Runs before CSS to restore the selected theme without a light flash. --}}
<script>
(() => {
    const key = 'nitropurity.theme';
    const root = document.documentElement;
    const normalize = value => value === 'dark' ? 'dark' : 'light';
    const apply = value => {
        const theme = normalize(value);
        root.dataset.theme = theme;
        document.querySelectorAll('[data-theme-toggle]').forEach(button => {
            button.hidden = false;
            if (button.hasAttribute('aria-pressed')) button.setAttribute('aria-pressed', String(theme === 'dark'));
            button.title = theme === 'dark' ? 'Gunakan mode terang' : 'Gunakan mode gelap';
            if (button.hasAttribute('data-theme-icon-only')) button.setAttribute('aria-label', button.title);
            button.querySelectorAll('[data-theme-icon]').forEach(icon => { icon.hidden = icon.dataset.themeIcon === theme; });
        });
    };
    let saved = 'light';
    try { saved = window.localStorage.getItem(key); } catch {}
    apply(saved);
    document.addEventListener('DOMContentLoaded', () => apply(root.dataset.theme), {once: true});
    document.addEventListener('click', event => {
        if (!event.target.closest('[data-theme-toggle]')) return;
        const theme = root.dataset.theme === 'dark' ? 'light' : 'dark';
        apply(theme);
        try { window.localStorage.setItem(key, theme); } catch {}
    });
    window.addEventListener('storage', event => {
        if (event.key === key || event.key === null) apply(event.newValue);
    });
})();
</script>
