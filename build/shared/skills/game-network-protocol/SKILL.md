---
name: game-network-protocol
description: "Game traffic work: capture, decode, replay, and fuzz client-server protocols."
category: game-cheats
---

# Game Network Protocol Work

Capture, decode and drive a game's client-server traffic. Local tooling - Wireshark, Python, your own harness. No service, no key.

## 1. Capture

| Layer | Tool | Note |
|---|---|---|
| Raw sockets | `pktmon` (Windows), `tcpdump` (Linux) | needs admin, sees everything |
| Loopback | `RawCap`, `Npcap` loopback adapter | `127.0.0.1` is invisible to a normal capture |
| Process-scoped | Fiddler, mitmproxy | only helps if the game honours the system proxy |
| TLS | `SSLKEYLOGFILE` + Wireshark | works only for clients that log keys |
| In-process | hook `send`/`recv`/`WSASend`/`WSARecv` | bypasses TLS entirely |

In-process hooking is the reliable path. A game that pins certificates or uses a custom TLS stack will not cooperate with a proxy. Hooking `WSASend`/`WSARecv` in the client gives you plaintext before encryption and after decryption.

```cpp
int WSAAPI hookedSend(SOCKET s, const char* buf, int len, int flags) {
    logFrame(s, (const uint8_t*)buf, len, true);
    return realSend(s, buf, len, flags);
}
```

## 2. Transport identification

| Signal | Likely transport |
|---|---|
| UDP, fixed 20-40 byte packets, high rate | custom binary, tick-based |
| UDP, `ENet` handshake (`0x01` connect) | ENet |
| UDP, `0xFFFFFFFF` magic | GameNetworkingSockets / Steam |
| TCP, length-prefixed | custom, reliable |
| TCP + HTTP/2 | gRPC or WebSocket over TLS |
| QUIC (`0x00000001` version) | HTTP/3, sometimes a custom QUIC |

Check the first four bytes. A `0xFFFFFFFF` prefix followed by a 4-byte command id is Source-engine style. A 2-byte little-endian length followed by a 2-byte type is common in mobile titles.

## 3. Framing

Every protocol has one of these length schemes:

```
[u16 len][payload]                 little endian, len includes header
[u32 len][payload]                 big endian, len excludes header
[varint len][payload]              protobuf-style
[u16 type][u16 len][payload]       typed frame
```

Write the decoder against the observed stream, not against a guess. A wrong length assumption desyncs after the first packet and every subsequent frame is garbage.

```python
def frames(buf, be=False):
    i = 0
    while i + 2 <= len(buf):
        n = int.from_bytes(buf[i:i+2], 'big' if be else 'little')
        if n < 2 or i + n > len(buf):
            break
        yield buf[i+2:i+n]
        i += n
```

## 4. Protobuf and varints

A varint is 7 bits per byte, low group first, high bit = continue.

```python
def varint(b, i):
    shift = 0
    out = 0
    while True:
        x = b[i]; i += 1
        out |= (x & 0x7F) << shift
        if not (x & 0x80):
            return out, i
        shift += 7
        if shift > 63:
            raise ValueError('varint too long')
```

A protobuf field header is `(field_number << 3) | wire_type`. Wire types: `0` varint, `1` fixed64, `2` length-delimited, `5` fixed32. Without a `.proto` you can still decode structurally: dump field numbers and wire types, and infer meaning from value ranges across captures.

`protoc --decode_raw < frame.bin` does this without a schema.

## 5. State machine

Map the session before touching values:

```
connect -> auth -> enter_world -> spawn -> tick loop -> disconnect
```

| Phase | What to look for |
|---|---|
| auth | token, session id, version string, platform id |
| enter_world | map id, player id, entity table |
| tick | position, rotation, input bitfield, sequence number |
| events | damage, kill, chat, item pickup |

Log every distinct `(direction, type, size)` triple for 60 seconds. The tick loop is the high-frequency, fixed-size one. Auth is the one that happens once and is largest.

## 6. Sequence numbers and checksums

Most tick packets carry a monotonically increasing sequence number and often a checksum.

- Sequence: `u16` or `u32` near the start of the payload, increments by 1 per packet. Replay out of order and the server drops the packet silently.
- Checksum: often a 2-byte sum or CRC16 over the payload with a fixed seed. Correlate by flipping one byte and watching which field changes.
- Timestamp: 4-byte millisecond counter, used for lag compensation. Modifying it changes how the server interpolates you.

Never replay a captured tick packet twice without incrementing the sequence. That is the first thing a server rejects.

## 7. Replay harness

```python
import socket, time, struct

class Session:
    def __init__(self, host, port):
        self.s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
        self.s.settimeout(1.0)
        self.addr = (host, port)
        self.seq = 0

    def send(self, payload):
        self.s.sendto(payload, self.addr)

    def recv(self):
        try:
            return self.s.recvfrom(4096)[0]
        except socket.timeout:
            return None
```

Rules:

- Replay into a local server or a private instance. A live replay modifies real state.
- Keep a clock. Tick-based protocols expect a packet every `1000/tickrate` ms; send too fast and you are rate-limited, too slow and you are dropped as idle.
- Log both directions with a monotonic timestamp. Divergence between your clock and the server's is the most common cause of "the packet is ignored".

## 8. TLS and pinning

Ordered by cost:

1. `SSLKEYLOGFILE` - works if the client uses a standard TLS library without pinning.
2. Hook the TLS read/write functions in-process (`SSL_write`, `SSL_read`, BoringSSL equivalents).
3. Hook one layer below - the socket - and decrypt is irrelevant because you never see ciphertext.
4. Patch the pinning check out of the binary. Fragile across updates; find the certificate hash comparison and force the branch.

Certificate pinning compares a hash of the server's public key or certificate against a constant in the binary. Locate the constant (32 bytes for SHA-256), find its cross-references, and inspect the comparison's branch target.

## 9. Fuzzing

Bounded and offline. A game server is a parser with a state machine; the interesting bugs are in the deserializer.

```python
def mutate(payload, n=1000):
    import random
    for _ in range(n):
        b = bytearray(payload)
        for _ in range(random.randint(1, 8)):
            i = random.randrange(len(b))
            b[i] ^= 1 << random.randrange(8)
        yield bytes(b)
```

Constraints that keep the fuzz meaningful: keep the length header consistent with the payload, keep the sequence number monotonic, keep the type field valid. A frame the server drops at the length check never reaches the parser.

Watch for: crash, connection reset without a clean disconnect, response with a different type than expected, or a length field in the response larger than the connection allows.

## 10. Failure table

| Symptom | Cause |
|---|---|
| Proxy sees no traffic | game ignores system proxy, or uses UDP |
| Decoded frames desync | wrong length field size or endianness |
| Server ignores replay | stale sequence number or timestamp |
| Works for 30s then dropped | no keepalive; server expects a tick |
| Capture empty on `127.0.0.1` | loopback needs a loopback capture adapter |
