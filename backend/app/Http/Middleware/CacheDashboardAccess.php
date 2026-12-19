<?php

namespace App\Http\Middleware;

use Closure;
use Illuminate\Http\Request;
use Symfony\Component\HttpFoundation\Response;

final class CacheDashboardAccess
{
    public function handle(Request $request, Closure $next): Response
    {
        // Long-lived legacy SSE must continue rechecking scope inside its loop.
        if ($request->boolean('once')) $request->attributes->set('dashboard_access_snapshot', true);
        return $next($request);
    }
}
