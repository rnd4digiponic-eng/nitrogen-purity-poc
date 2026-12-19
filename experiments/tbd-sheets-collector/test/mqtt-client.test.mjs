import test from 'node:test';
import assert from 'node:assert/strict';
import { Duplex } from 'node:stream';
import { MinimalMqttClient } from '../src/mqtt-client.mjs';

function encodeVarLen(len) {
  const bytes = [];
  let x = len;
  do {
    let b = x % 128;
    x = Math.floor(x / 128);
    if (x > 0) b |= 0x80;
    bytes.push(b);
  } while (x > 0);
  return Buffer.from(bytes);
}

function buildServerPublish(topic, message, qos = 0, packetId = 1) {
  const topicBuf = Buffer.from(topic, 'utf8');
  const msgBuf = Buffer.from(message, 'utf8');
  const headerParts = [Buffer.alloc(2)];
  headerParts[0].writeUInt16BE(topicBuf.length, 0);
  headerParts.push(topicBuf);
  if (qos > 0) {
    const idBuf = Buffer.alloc(2);
    idBuf.writeUInt16BE(packetId, 0);
    headerParts.push(idBuf);
  }
  const body = Buffer.concat([...headerParts, msgBuf]);
  const firstByte = 0x30 | ((qos & 0x03) << 1);
  return Buffer.concat([Buffer.from([firstByte]), encodeVarLen(body.length), body]);
}

function createPairedMemorySocket(onBrokerWrite) {
  const clientSide = new Duplex({
    read() {},
    write(chunk, _enc, cb) {
      onBrokerWrite(Buffer.from(chunk));
      cb();
    },
  });
  return clientSide;
}

test('MinimalMqttClient menangani CONNECT/SUBSCRIBE, fragmentasi TCP, multi-byte length (>200B), dan QoS 1 PUBACK', async () => {
  const receivedControlPackets = [];
  let brokerBuf = Buffer.alloc(0);
  let clientSocket = null;

  function onBrokerReceive(chunk) {
    brokerBuf = Buffer.concat([brokerBuf, chunk]);
    while (brokerBuf.length >= 2) {
      const b0 = brokerBuf[0];
      let mult = 1;
      let rem = 0;
      let idx = 1;
      let done = false;
      while (idx < brokerBuf.length) {
        const eb = brokerBuf[idx++];
        rem += (eb & 0x7f) * mult;
        if ((eb & 0x80) === 0) {
          done = true;
          break;
        }
        mult *= 128;
      }
      if (!done || brokerBuf.length < idx + rem) return;
      const pkt = brokerBuf.subarray(0, idx + rem);
      brokerBuf = brokerBuf.subarray(idx + rem);

      const type = b0 & 0xf0;
      receivedControlPackets.push(type);
      if (type === 0x10) {
        // CONNACK accepted
        clientSocket.push(Buffer.from([0x20, 0x02, 0x00, 0x00]));
      } else if (type === 0x80) {
        // SUBACK
        const pid = pkt.subarray(idx, idx + 2);
        clientSocket.push(Buffer.concat([Buffer.from([0x90, 0x03]), pid, Buffer.from([0x01])]));
      } else if (type === 0x40) {
        // PUBACK dari client diterima
        const pid = pkt.readUInt16BE(idx);
        receivedControlPackets.push(`PUBACK:${pid}`);
      }
    }
  }

  const client = new MinimalMqttClient({
    username: 'u1',
    password: 'p1',
    clientId: 'test-client-1',
    keepaliveSec: 20,
    socketFactory: (onConnect) => {
      clientSocket = createPairedMemorySocket(onBrokerReceive);
      queueMicrotask(onConnect);
      return clientSocket;
    },
  });

  const messages = [];
  client.on('message', (topic, text) => messages.push({ topic, text }));

  await new Promise((resolve, reject) => {
    client.once('connected', () => {
      client.subscribe(['nitropurity/+/event', 'nitropurity/+/response'], 1);
      resolve();
    });
    client.once('error', reject);
    client.connect();
  });

  await new Promise((r) => setTimeout(r, 20));

  // Kirim payload JSON > 200 bytes (multi-byte remaining length) dipecah-pecah per 7 byte
  const largePayload = JSON.stringify({
    name: 'measurement.sample',
    padding: 'x'.repeat(240),
    data: { sample_index: 5, oxygen_raw_percent: 0.29 },
  });
  const wirePacket = buildServerPublish('nitropurity/fcb46756d408/event', largePayload, 1, 42);
  for (let i = 0; i < wirePacket.length; i += 7) {
    clientSocket.push(wirePacket.subarray(i, Math.min(i + 7, wirePacket.length)));
  }

  await new Promise((r) => setTimeout(r, 30));

  client.end();

  assert.equal(messages.length, 1);
  assert.equal(messages[0].topic, 'nitropurity/fcb46756d408/event');
  assert.equal(messages[0].text, largePayload);
  assert.ok(receivedControlPackets.includes(0x10)); // CONNECT
  assert.ok(receivedControlPackets.includes(0x80)); // SUBSCRIBE
  assert.ok(receivedControlPackets.includes('PUBACK:42'));
  assert.ok(receivedControlPackets.includes(0xe0)); // DISCONNECT
});

test('MinimalMqttClient mendeteksi PINGRESP timeout dan memutus koneksi half-open untuk reconnect', async () => {
  let clientSocket = null;
  let pingCount = 0;
  let socketDestroyed = false;

  const client = new MinimalMqttClient({
    clientId: 'test-ping-timeout',
    keepaliveSec: 10,
    pingIntervalMs: 30,
    socketFactory: (onConnect) => {
      clientSocket = createPairedMemorySocket((chunk) => {
        const type = chunk[0] & 0xf0;
        if (type === 0x10) {
          clientSocket.push(Buffer.from([0x20, 0x02, 0x00, 0x00])); // CONNACK
        } else if (type === 0xc0) {
          pingCount++; // Sengaja TIDAK membalas PINGRESP untuk simulasi TCP half-open
        }
      });
      const origDestroy = clientSocket.destroy.bind(clientSocket);
      clientSocket.destroy = (...args) => {
        socketDestroyed = true;
        return origDestroy(...args);
      };
      queueMicrotask(onConnect);
      return clientSocket;
    },
  });

  const errors = [];
  client.on('error', (err) => errors.push(err.message));

  await new Promise((resolve) => {
    client.once('connected', resolve);
    client.connect();
  });

  await new Promise((r) => setTimeout(r, 95));
  client.end();

  assert.ok(pingCount >= 1, 'Harus mengirim minimal 1 PINGREQ');
  assert.equal(socketDestroyed, true, 'Socket half-open harus diputus saat PINGRESP timeout');
  assert.ok(errors.some((m) => /PINGRESP timeout/i.test(m)), `Error PINGRESP timeout tidak muncul: ${errors.join(', ')}`);
});
