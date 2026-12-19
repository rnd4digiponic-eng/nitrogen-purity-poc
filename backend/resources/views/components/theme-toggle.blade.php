@props(['iconOnly' => false])
<button type="button" class="theme-toggle secondary {{ $iconOnly ? 'theme-toggle-icon' : '' }}" data-theme-toggle @if($iconOnly) data-theme-icon-only aria-label="Gunakan mode gelap" @else aria-label="Mode gelap" aria-pressed="false" @endif title="Gunakan mode gelap" hidden>
    <span class="theme-symbol" data-theme-icon="dark"><x-icon name="moon" /></span>
    <span class="theme-symbol" data-theme-icon="light" hidden><x-icon name="sun" /></span>
    @unless($iconOnly)<span>Mode gelap</span>@endunless
</button>
