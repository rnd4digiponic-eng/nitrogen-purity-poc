import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import net from 'node:net';
import tls from 'node:tls';

function encodeUtf8(str) {
  const buf = Buffer.from(String(str), 'utf8');
  const out = Buffer.allocUnsafe(2 + buf.length);
  out.writeUInt16BE(buf.length, 0);
  buf.copy(out, 2);
  return out;
}

function encodeRemainingLength(length) {
  const bytes = [];
  let x = length;
  do {
    let encodedByte = x % 128;
    x = Math.floor(x / 128);
    if (x > 0) encodedByte |= 0x80;
    bytes.push(encodedByte);
  } while (x > 0);
  return Buffer.from(bytes);
}

function buildPacket(headerByte, variableAndPayload) {
  const remLen = encodeRemainingLength(variableAndPayload.length);
  return Buffer.concat([Buffer.from([headerByte]), remLen, variableAndPayload]);
}

export class MinimalMqttClient extends EventEmitter {
  constructor(options = {}) {
    super();
    this.host = options.host ?? '127.0.0.1';
    this.port = Number(options.port ?? 1883);
    this.username = options.username ?? '';
    this.password = options.password ?? '';
    this.useTls = Boolean(options.tls);
    this.caFile = options.caFile ?? '';
    this.clientId = options.clientId ?? `nitropurity-exp-${process.pid}`;
    this.keepaliveSec = Math.max(10, Number(options.keepaliveSec ?? 30));
    this.pingIntervalMs = Number(options.pingIntervalMs ?? Math.max(5000, this.keepaliveSec * 500));
    this.socketFactory = options.socketFactory ?? null;

    this.socket = null;
    this.buffer = Buffer.alloc(0);
    this.connected = false;
    this.stopped = false;
    this.awaitingPingResp = false;
    this.packetId = 1;
    this.reconnectDelayMs = 1000;
    this.reconnectTimer = null;
    this.pingTimer = null;
  }

  nextPacketId() {
    this.packetId = this.packetId >= 65535 ? 1 : this.packetId + 1;
    return this.packetId;
  }

  connect() {
    this.stopped = false;
    this.openSocket();
  }

  openSocket() {
    if (this.stopped) return;
    this.clearTimers();
    this.buffer = Buffer.alloc(0);

    const onConnect = () => {
      this.sendConnect();
    };

    if (this.socketFactory) {
      this.socket = this.socketFactory(onConnect);
    } else if (this.useTls) {
      const tlsOpts = {
        host: this.host,
        port: this.port,
        servername: this.host,
      };
      if (this.caFile && fs.existsSync(this.caFile)) {
        tlsOpts.ca = fs.readFileSync(this.caFile);
      }
      this.socket = tls.connect(tlsOpts, onConnect);
    } else {
      this.socket = net.createConnection({ host: this.host, port: this.port }, onConnect);
    }

    this.socket.setNoDelay?.(true);
    this.socket.on('data', (chunk) => this.handleData(chunk));
    this.socket.on('error', (err) => {
      this.emit('error', err);
    });
    this.socket.on('close', () => {
      const wasConnected = this.connected;
      this.connected = false;
      this.awaitingPingResp = false;
      this.clearTimers();
      if (wasConnected) {
        this.emit('disconnected');
      }
      if (!this.stopped) {
        this.scheduleReconnect();
      }
    });
  }

  scheduleReconnect() {
    if (this.stopped || this.reconnectTimer) return;
    const delay = this.reconnectDelayMs;
    this.reconnectDelayMs = Math.min(30000, this.reconnectDelayMs * 2);
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      this.openSocket();
    }, delay);
  }

  clearTimers() {
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.pingTimer) {
      clearInterval(this.pingTimer);
      this.pingTimer = null;
    }
  }

  writeRaw(buf) {
    if (this.socket && !this.socket.destroyed) {
      this.socket.write(buf);
    }
  }

  sendConnect() {
    let connectFlags = 0x02; // Clean session
    const payloadParts = [encodeUtf8(this.clientId)];
    if (this.username) {
      connectFlags |= 0x80;
      payloadParts.push(encodeUtf8(this.username));
      if (this.password) {
        connectFlags |= 0x40;
        payloadParts.push(encodeUtf8(this.password));
      }
    }

    const varHeader = Buffer.from([
      0x00, 0x04,
      0x4d, 0x51, 0x54, 0x54, // "MQTT"
      0x04, // MQTT 3.1.1
      connectFlags,
      (this.keepaliveSec >> 8) & 0xff,
      this.keepaliveSec & 0xff,
    ]);

    this.writeRaw(buildPacket(0x10, Buffer.concat([varHeader, ...payloadParts])));
  }

  subscribe(topics, qos = 1) {
    const list = Array.isArray(topics) ? topics : [topics];
    if (!list.length) return;
    const id = this.nextPacketId();
    const idBuf = Buffer.from([(id >> 8) & 0xff, id & 0xff]);
    const topicParts = [];
    for (const topic of list) {
      topicParts.push(encodeUtf8(topic));
      topicParts.push(Buffer.from([qos & 0x03]));
    }
    this.writeRaw(buildPacket(0x82, Buffer.concat([idBuf, ...topicParts])));
  }

  handleData(chunk) {
    this.buffer = Buffer.concat([this.buffer, chunk]);

    while (this.buffer.length >= 2) {
      const byte0 = this.buffer[0];
      let multiplier = 1;
      let remLength = 0;
      let idx = 1;
      let hasAllLengthBytes = false;

      while (idx < this.buffer.length) {
        const encodedByte = this.buffer[idx];
        remLength += (encodedByte & 0x7f) * multiplier;
        idx++;
        if ((encodedByte & 0x80) === 0) {
          hasAllLengthBytes = true;
          break;
        }
        multiplier *= 128;
        if (multiplier > 128 * 128 * 128) {
          this.emit('error', new Error('MQTT malformed remaining length'));
          this.socket?.destroy();
          return;
        }
      }

      if (!hasAllLengthBytes) return;
      const totalPacketLen = idx + remLength;
      if (this.buffer.length < totalPacketLen) return;

      const body = this.buffer.subarray(idx, totalPacketLen);
      this.buffer = this.buffer.subarray(totalPacketLen);
      this.handlePacket(byte0, body);
    }
  }

  handlePacket(byte0, body) {
    const type = byte0 & 0xf0;
    // Setiap paket masuk dari broker membuktikan link TCP masih hidup
    this.awaitingPingResp = false;

    if (type === 0x20) {
      // CONNACK
      const rc = body.length >= 2 ? body[1] : 255;
      if (rc !== 0) {
        this.emit('error', new Error(`MQTT CONNACK ditolak dengan kode ${rc}`));
        this.socket?.destroy();
        return;
      }
      this.connected = true;
      this.awaitingPingResp = false;
      this.reconnectDelayMs = 1000;
      this.pingTimer = setInterval(() => {
        if (!this.connected) return;
        if (this.awaitingPingResp) {
          this.emit('error', new Error('MQTT PINGRESP timeout — koneksi half-open diputus untuk reconnect.'));
          this.socket?.destroy();
          return;
        }
        this.awaitingPingResp = true;
        this.writeRaw(Buffer.from([0xc0, 0x00]));
      }, this.pingIntervalMs);
      this.emit('connected');
      return;
    }

    if (type === 0xd0) {
      // PINGRESP
      this.awaitingPingResp = false;
      return;
    }

    if (type === 0x30) {
      // PUBLISH
      if (body.length < 2) return;
      const qos = (byte0 >> 1) & 0x03;
      const topicLen = body.readUInt16BE(0);
      if (2 + topicLen > body.length) return;
      const topic = body.subarray(2, 2 + topicLen).toString('utf8');
      let cursor = 2 + topicLen;
      if (qos > 0) {
        if (cursor + 2 > body.length) return;
        const packetId = body.readUInt16BE(cursor);
        cursor += 2;
        if (qos === 1) {
          this.writeRaw(Buffer.from([0x40, 0x02, (packetId >> 8) & 0xff, packetId & 0xff]));
        } else if (qos === 2) {
          this.writeRaw(Buffer.from([0x50, 0x02, (packetId >> 8) & 0xff, packetId & 0xff]));
        }
      }
      const payloadText = body.subarray(cursor).toString('utf8');
      this.emit('message', topic, payloadText);
      return;
    }

    if (type === 0x60 && body.length >= 2) {
      // PUBREL -> PUBCOMP
      const packetId = body.readUInt16BE(0);
      this.writeRaw(Buffer.from([0x70, 0x02, (packetId >> 8) & 0xff, packetId & 0xff]));
    }
  }

  end() {
    this.stopped = true;
    this.clearTimers();
    if (this.connected && this.socket && !this.socket.destroyed) {
      try {
        this.socket.write(Buffer.from([0xe0, 0x00]));
      } catch {
        // abaikan error socket saat shutdown
      }
    }
    this.connected = false;
    this.socket?.end();
    this.socket?.destroy();
  }
}

