<?php

namespace App\Http\Middleware;

use Closure;
use Illuminate\Http\Request;
use Symfony\Component\HttpFoundation\Response;

final class RequirePasswordChanged
{
    public function handle(Request $request, Closure $next): Response
    {
        if ($request->user()?->must_change_password === true) {
            abort(409, 'PASSWORD_CHANGE_REQUIRED');
        }

        return $next($request);
    }
}
