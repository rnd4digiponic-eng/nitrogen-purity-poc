<div class="ota-pagination"><span>{{ $paginator->firstItem() ?? 0 }}–{{ $paginator->lastItem() ?? 0 }} dari {{ $paginator->total() }}</span><div class="ota-actions">
@if($paginator->previousPageUrl())<a class="button-link secondary" href="{{ $paginator->previousPageUrl() }}">Sebelumnya</a>@endif
<span>Halaman {{ $paginator->currentPage() }} dari {{ $paginator->lastPage() }}</span>
@if($paginator->nextPageUrl())<a class="button-link secondary" href="{{ $paginator->nextPageUrl() }}">Berikutnya</a>@endif
</div></div>
