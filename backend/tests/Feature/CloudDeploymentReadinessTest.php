<?php

declare(strict_types=1);

namespace Tests\Feature;

use Illuminate\Contracts\Http\Kernel as HttpKernel;
use Illuminate\Http\Middleware\TrustProxies;
use Illuminate\Http\Request;
use Tests\TestCase;

final class CloudDeploymentReadinessTest extends TestCase
{
    public function test_mysql_database_config_includes_ssl_ca_only_when_configured(): void
    {
        $prevGetenv = getenv('MYSQL_ATTR_SSL_CA');
        $hadEnv = array_key_exists('MYSQL_ATTR_SSL_CA', $_ENV);
        $prevEnv = $_ENV['MYSQL_ATTR_SSL_CA'] ?? null;
        $hadServer = array_key_exists('MYSQL_ATTR_SSL_CA', $_SERVER);
        $prevServer = $_SERVER['MYSQL_ATTR_SSL_CA'] ?? null;

        try {
            $this->setEnvVar('MYSQL_ATTR_SSL_CA', null);
            $withoutCa = require base_path('config/database.php');
            $this->assertSame([], $withoutCa['connections']['mysql']['options']);

            $this->setEnvVar('MYSQL_ATTR_SSL_CA', '/etc/ssl/cert.pem');
            $withCa = require base_path('config/database.php');
            $sslKey = PHP_VERSION_ID >= 80400 && class_exists(\Pdo\Mysql::class)
                ? \Pdo\Mysql::ATTR_SSL_CA
                : \PDO::MYSQL_ATTR_SSL_CA;

            $this->assertSame('/etc/ssl/cert.pem', $withCa['connections']['mysql']['options'][$sslKey] ?? null);
        } finally {
            $this->restoreEnvVar('MYSQL_ATTR_SSL_CA', $prevGetenv, $hadEnv, $prevEnv, $hadServer, $prevServer);
        }
    }

    public function test_trusted_proxies_supports_cloud_https_headers_and_preserves_local_default(): void
    {
        $prevGetenv = getenv('TRUSTED_PROXIES');
        $hadEnv = array_key_exists('TRUSTED_PROXIES', $_ENV);
        $prevEnv = $_ENV['TRUSTED_PROXIES'] ?? null;
        $hadServer = array_key_exists('TRUSTED_PROXIES', $_SERVER);
        $prevServer = $_SERVER['TRUSTED_PROXIES'] ?? null;

        try {
            // Mode cloud: TRUSTED_PROXIES=* menerima header proxy eksternal & URL OTA HTTPS
            $this->setEnvVar('TRUSTED_PROXIES', '*');
            TrustProxies::flushState();
            $cloudApp = require base_path('bootstrap/app.php');
            $cloudKernel = $cloudApp->make(HttpKernel::class);

            $cloudReq = Request::create('/up', 'GET', [], [], [], [
                'REMOTE_ADDR' => '10.20.30.40',
                'HTTP_HOST' => 'nitrogen-purity-poc.onrender.com',
                'HTTP_X_FORWARDED_HOST' => 'nitrogen-purity-poc.onrender.com',
                'HTTP_X_FORWARDED_PORT' => '443',
                'HTTP_X_FORWARDED_PROTO' => 'https',
                'HTTP_X_FORWARDED_FOR' => '203.0.113.5',
            ]);
            $cloudRes = $cloudKernel->handle($cloudReq);
            $cloudKernel->terminate($cloudReq, $cloudRes);

            $this->assertSame(200, $cloudRes->getStatusCode());
            $this->assertTrue($cloudReq->isSecure());
            $this->assertSame('203.0.113.5', $cloudReq->getClientIp());
            $otaUrl = $cloudApp->make('url')->route('firmware.device-download', ['token' => 'sample'], true);
            $this->assertStringStartsWith('https://nitrogen-purity-poc.onrender.com/api/v1/device-firmware-download/sample', $otaUrl);

            // Mode default lokal: TRUSTED_PROXIES tidak diset -> hanya 127.0.0.1 dan ::1 yang dipercaya
            $this->setEnvVar('TRUSTED_PROXIES', null);
            TrustProxies::flushState();
            $localApp = require base_path('bootstrap/app.php');
            $localKernel = $localApp->make(HttpKernel::class);

            $spoofedReq = Request::create('/up', 'GET', [], [], [], [
                'REMOTE_ADDR' => '10.20.30.40',
                'HTTP_HOST' => '127.0.0.1:8000',
                'HTTP_X_FORWARDED_PROTO' => 'https',
                'HTTP_X_FORWARDED_FOR' => '203.0.113.5',
            ]);
            $spoofedRes = $localKernel->handle($spoofedReq);
            $localKernel->terminate($spoofedReq, $spoofedRes);

            $this->assertSame(200, $spoofedRes->getStatusCode());
            $this->assertFalse($spoofedReq->isSecure());
            $this->assertSame('10.20.30.40', $spoofedReq->getClientIp());

            $loopbackReq = Request::create('/up', 'GET', [], [], [], [
                'REMOTE_ADDR' => '127.0.0.1',
                'HTTP_HOST' => 'localhost:8080',
                'HTTP_X_FORWARDED_PROTO' => 'https',
            ]);
            $loopbackRes = $localKernel->handle($loopbackReq);
            $localKernel->terminate($loopbackReq, $loopbackRes);

            $this->assertSame(200, $loopbackRes->getStatusCode());
            $this->assertTrue($loopbackReq->isSecure());
        } finally {
            $this->restoreEnvVar('TRUSTED_PROXIES', $prevGetenv, $hadEnv, $prevEnv, $hadServer, $prevServer);
            TrustProxies::flushState();
            require base_path('bootstrap/app.php');
        }
    }

    private function setEnvVar(string $key, ?string $value): void
    {
        if ($value === null) {
            putenv($key);
            unset($_ENV[$key], $_SERVER[$key]);
            return;
        }

        putenv("{$key}={$value}");
        $_ENV[$key] = $value;
        $_SERVER[$key] = $value;
    }

    private function restoreEnvVar(
        string $key,
        string|false $prevGetenv,
        bool $hadEnv,
        mixed $prevEnv,
        bool $hadServer,
        mixed $prevServer,
    ): void {
        if ($prevGetenv === false) {
            putenv($key);
        } else {
            putenv("{$key}={$prevGetenv}");
        }

        if ($hadEnv) {
            $_ENV[$key] = $prevEnv;
        } else {
            unset($_ENV[$key]);
        }

        if ($hadServer) {
            $_SERVER[$key] = $prevServer;
        } else {
            unset($_SERVER[$key]);
        }
    }
}

