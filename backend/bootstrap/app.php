<?php

use App\Http\Middleware\AuthenticatePosClient;
use App\Http\Middleware\AttachRequestId;
use App\Http\Middleware\AuditHttpMutations;
use App\Http\Middleware\EnsureActiveUser;
use App\Http\Middleware\RequirePasswordChanged;
use App\Http\Middleware\RequirePermission;
use Illuminate\Foundation\Application;
use Illuminate\Foundation\Configuration\Exceptions;
use Illuminate\Foundation\Configuration\Middleware;
use Illuminate\Auth\AuthenticationException;
use Illuminate\Auth\Access\AuthorizationException;
use Illuminate\Database\Eloquent\ModelNotFoundException;
use Illuminate\Http\Request;
use Illuminate\Validation\ValidationException;
use Symfony\Component\HttpKernel\Exception\HttpExceptionInterface;

return Application::configure(basePath: dirname(__DIR__))
    ->withRouting(web: __DIR__.'/../routes/web.php', api: __DIR__.'/../routes/api.php', commands: __DIR__.'/../routes/console.php', channels: __DIR__.'/../routes/channels.php', health: '/up')
    ->withMiddleware(function (Middleware $middleware): void {
        $trustedProxiesRaw = trim((string) env('TRUSTED_PROXIES', '127.0.0.1,::1'));
        $trustedProxies = $trustedProxiesRaw === '*'
            ? '*'
            : array_values(array_filter(
                array_map('trim', explode(',', $trustedProxiesRaw)),
                static fn (string $proxy): bool => $proxy !== '',
            ));
        $middleware->trustProxies(
            at: $trustedProxies === [] ? ['127.0.0.1', '::1'] : $trustedProxies,
            headers: Request::HEADER_X_FORWARDED_FOR
                | Request::HEADER_X_FORWARDED_HOST
                | Request::HEADER_X_FORWARDED_PORT
                | Request::HEADER_X_FORWARDED_PROTO,
        );
        $middleware->append(AttachRequestId::class);
        $middleware->append(AuditHttpMutations::class);
        $middleware->alias([
            'pos.client' => AuthenticatePosClient::class,
            'permission' => RequirePermission::class,
            'active.user' => EnsureActiveUser::class,
            'password.changed' => RequirePasswordChanged::class,
        ]);
    })
    ->withExceptions(function (Exceptions $exceptions): void {
        $exceptions->render(function (Throwable $error, Request $request) {
            if (!$request->is('api/*')) return null;
            $status = 500;
            $code = 'INTERNAL_ERROR';
            $message = 'Terjadi kesalahan internal.';
            $details = null;
            if ($error instanceof ValidationException) {
                $status = 422; $code = 'VALIDATION_FAILED'; $message = 'Data request tidak valid.'; $details = $error->errors();
            } elseif ($error instanceof AuthenticationException) {
                $status = 401; $code = 'UNAUTHENTICATED'; $message = 'Autentikasi diperlukan.';
            } elseif ($error instanceof AuthorizationException) {
                $status = 403; $code = 'API_PERMISSION_DENIED'; $message = 'Akses ditolak.';
            } elseif ($error instanceof ModelNotFoundException) {
                $status = 404; $code = 'RESOURCE_NOT_FOUND'; $message = 'Resource tidak ditemukan.';
            } elseif ($error instanceof HttpExceptionInterface) {
                $status = $error->getStatusCode();
                $candidate = trim($error->getMessage());
                $code = preg_match('/^[A-Z][A-Z0-9_]{2,95}$/', $candidate) ? $candidate : match ($status) {401=>'UNAUTHENTICATED',403=>'API_PERMISSION_DENIED',404=>'RESOURCE_NOT_FOUND',409=>'RESOURCE_CONFLICT',422=>'VALIDATION_FAILED',429=>'RATE_LIMITED',default=>'HTTP_ERROR'};
                $message = $candidate !== '' && $code === 'HTTP_ERROR' ? $candidate : match ($status) {401=>'Autentikasi diperlukan.',403=>'Akses ditolak.',404=>'Resource tidak ditemukan.',409=>'Terjadi konflik state/resource.',422=>'Data request tidak valid.',429=>'Terlalu banyak request.',default=>'Request tidak dapat diproses.'};
            }
            $payload = ['error'=>['code'=>$code,'message'=>$message]];
            if ($details !== null) $payload['error']['details'] = $details;
            $payload['meta'] = ['request_id'=>$request->attributes->get('request_id')];
            return response()->json($payload,$status);
        });
    })
    ->create();
