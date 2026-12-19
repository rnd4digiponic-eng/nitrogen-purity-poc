<nav class="history-pagination" aria-label="Halaman {{ $label }}">
    <span>{{ $pages->total() ? $pages->firstItem().'–'.$pages->lastItem().' dari '.$pages->total() : '0 data' }}</span>
    <div>
        @if($pages->previousPageUrl())<a class="secondary" href="{{ $pages->previousPageUrl() }}" rel="prev">Sebelumnya</a>@endif
        <span>Halaman {{ $pages->currentPage() }} dari {{ $pages->lastPage() }}</span>
        @if($pages->hasMorePages())<a class="secondary" href="{{ $pages->nextPageUrl() }}" rel="next">Berikutnya</a>@endif
    </div>
</nav>
