@props(['route', 'icon', 'active' => null])
@php($selected = $active ?? request()->routeIs($route))
<a href="{{ route($route) }}" class="nav-link {{ $selected ? 'active' : '' }}" @if($selected) aria-current="page" @endif><x-icon :name="$icon" /><span>{{ $slot }}</span></a>
