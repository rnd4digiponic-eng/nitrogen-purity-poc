<x-layout :title="$title ?? 'Dashboard'">{{ $slot ?? '' }}@yield('content')</x-layout>
