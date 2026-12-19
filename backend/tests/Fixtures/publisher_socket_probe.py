"""Isolated loopback MQTT/TLS fault probe. Requires PHP CLI, OpenSSL and Python 3.

Run from backend: python3 tests/Fixtures/publisher_socket_probe.py
Never loads Laravel, .env, credentials or the configured MQTT broker.
"""
from pathlib import Path
import json
import socket
import ssl
import subprocess
import tempfile
import threading

BACKEND = Path(__file__).resolve().parents[2]


def packet(conn):
    header = conn.recv(1)
    if not header:
        return None, b''
    length = 0
    multiplier = 1
    while True:
        byte = conn.recv(1)[0]
        length += (byte & 127) * multiplier
        if byte < 128:
            break
        multiplier *= 128
    body = b''
    while len(body) < length:
        chunk = conn.recv(length - len(body))
        if not chunk:
            raise EOFError()
        body += chunk
    return header[0], body


def probe(mode, certificate, key):
    server = socket.socket()
    server.bind(('127.0.0.1', 0))
    server.listen(1)
    server.settimeout(4)
    stop = threading.Event()
    errors = []

    def broker():
        try:
            connection, _ = server.accept()
            with connection:
                connection.settimeout(4)
                if mode in ('tls_ok', 'tls_untrusted'):
                    context = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
                    context.load_cert_chain(certificate, key)
                    connection = context.wrap_socket(connection, server_side=True)
                with connection:
                    if mode == 'tls_silent':
                        stop.wait(4)
                        return
                    packet(connection)
                    if mode == 'silent':
                        stop.wait(4)
                        return
                    if mode == 'partial':
                        connection.sendall(b'\x20\x02')
                        stop.wait(4)
                        return
                    connection.sendall(b'\x20\x02\x00\x00')
                    header, body = packet(connection)
                    if mode == 'no_puback':
                        stop.wait(4)
                        return
                    if header != 0x32:
                        raise AssertionError('Expected QoS 1 non-retained publish')
                    length = int.from_bytes(body[:2], 'big')
                    if body[2:2+length] != b'test/isolated' or body[4+length:] != b'fixture':
                        raise AssertionError('Wire payload changed')
                    connection.sendall(b'\x40\x02' + body[2+length:4+length])
                    stop.wait(4)
        except (ssl.SSLError, ConnectionError, EOFError) as error:
            if mode != 'tls_untrusted':
                errors.append(type(error).__name__)
        except Exception as error:
            errors.append(type(error).__name__)

    thread = threading.Thread(target=broker, daemon=True)
    thread.start()
    code = r'''
require $argv[1].'/vendor/autoload.php';
$client=new App\Domain\Messaging\Infrastructure\BoundedPublishMqttClient('127.0.0.1',(int)$argv[2],'isolated-probe',PhpMqtt\Client\MqttClient::MQTT_3_1_1);
$settings=new PhpMqtt\Client\ConnectionSettings;
if(str_starts_with($argv[3],'tls_'))$settings=$settings->setUseTls(true)->setTlsVerifyPeer(true)->setTlsVerifyPeerName(true);
if($argv[3]==='tls_ok')$settings=$settings->setTlsCertificateAuthorityFile($argv[4]);
$client->beginAttempt(.5);$started=hrtime(true);$ok=false;$failure=null;
try {$client->connect($settings,true);$client->publish('test/isolated','fixture',1,false);$client->waitForPublishAcknowledgement();$ok=true;}
catch(Throwable $error){$failure=$error->getMessage();}
finally{$client->closeTransport();}
echo json_encode(['ok'=>$ok,'failure'=>$failure,'phase'=>$client->phase(),'seconds'=>(hrtime(true)-$started)/1e9,'connected'=>$client->isConnected()]);
'''
    try:
        result = subprocess.run(['php', '-r', code, str(BACKEND), str(server.getsockname()[1]), mode, str(certificate)], capture_output=True, text=True, timeout=3, check=True)
        outcome = json.loads(result.stdout)
        assert outcome['seconds'] < 2 and not outcome['connected'], outcome
        if mode in ('ok', 'tls_ok'):
            assert outcome['ok'], outcome
        elif mode == 'tls_untrusted':
            assert not outcome['ok'] and outcome['phase'] == 'tls', outcome
        else:
            assert outcome['failure'] == 'MQTT_PUBLISH_DEADLINE', outcome
        assert not errors, errors
        print(json.dumps({'scenario':mode, **outcome}), flush=True)
    finally:
        stop.set()
        server.close()
        thread.join(1)


with tempfile.TemporaryDirectory(prefix='np-publisher-tls-') as directory:
    cert, key = Path(directory)/'cert.pem', Path(directory)/'key.pem'
    subprocess.run(['openssl','req','-x509','-newkey','rsa:2048','-nodes','-keyout',str(key),'-out',str(cert),'-days','1','-subj','/CN=127.0.0.1','-addext','subjectAltName=IP:127.0.0.1'], check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    for scenario in ['silent','partial','no_puback','ok','tls_silent','tls_untrusted','tls_ok']:
        probe(scenario,cert,key)
