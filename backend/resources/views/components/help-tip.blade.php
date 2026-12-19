@props(['label'])
<details class="help-tip">
    <summary aria-label="Penjelasan {{ $label }}"><span aria-hidden="true">?</span></summary>
    <span class="help-tip-content">{{ $slot }}</span>
</details>
