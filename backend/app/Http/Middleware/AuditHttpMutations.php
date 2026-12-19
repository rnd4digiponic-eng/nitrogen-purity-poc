<?php

namespace App\Http\Middleware;

use App\Application\AuditLogger;
use Closure;
use Illuminate\Http\Request;
use Symfony\Component\HttpFoundation\Response;

final class AuditHttpMutations
{
    public function __construct(private readonly AuditLogger $audit) {}

    public function handle(Request $request, Closure $next): Response
    {
        $response = $next($request);
        if (! $request->is('api/v1/*') || ! in_array($request->method(), ['POST', 'PUT', 'PATCH', 'DELETE'], true) || $response->getStatusCode() >= 400) {
            return $response;
        }
        $apiClient = $request->attributes->get('api_client');
        $actorType = $request->user() !== null ? 'user' : ($apiClient !== null ? 'api_client' : 'anonymous');
        $actorId = $request->user()?->id ?? $apiClient?->id;
        $route = $request->route();
        $uri = $route?->uri() ?? $request->path();
        $device = $request->route('device');
        $owner = $request->route('owner');
        $parameters = collect($request->route()?->parameters() ?? [])->map(
            static fn ($value) => is_object($value) && method_exists($value, 'getKey') ? $value->getKey() : $value
        )->all();
        $this->audit->write(
            strtolower($request->method()).':'.$uri,
            'http_route',
            $parameters['device'] ?? $parameters['user'] ?? $parameters['firmware'] ?? null,
            null,
            // Audit scalar input only; uploaded files may contain stream resources
            // and temporary paths. Firmware metadata is stored by the upload service.
            ['route_parameters' => $parameters, 'request' => \Illuminate\Support\Arr::except($request->input(), ['_token']), 'http_status' => $response->getStatusCode()],
            $request,
            $actorType,
            $actorId,
            $device instanceof \App\Domain\Fleet\Device ? $device->current_owner_id : ($owner instanceof \App\Domain\Tenancy\Owner ? $owner->id : null),
            $device instanceof \App\Domain\Fleet\Device ? $device->id : null,
        );

        return $response;
    }
}
