// the UDP socket a browser is not allowed to have.
//
// `osc_send` is the one `_norns` function that cannot be answered inside the
// page: there is no UDP in a browser, and there will not be, because a page
// that could send arbitrary datagrams to arbitrary hosts is a port scanner.
// So the page speaks WebSocket to this, and this speaks UDP to the world.
//
//   node tools/osc-relay.mjs [wsPort] [udpPort]     # default 7778 10111
//   then open the page with ?osc-relay=ws://localhost:7778
//
// It is deliberately symmetric: anything the page sends goes out as a
// datagram to the address in the frame, and any datagram arriving on the UDP
// port goes back to the page with the sender's address attached, which is
// what `_norns.osc.event(path, args, from)` wants for its third argument.
//
// THE FRAME, which is `src/osc/remote.ts`'s and is not OSC:
//
//     [u8 hostLen][host, UTF-8][u16 port, big endian][OSC bytes]
//
// WHAT IT IS NOT: a general WebSocket server. One client, no fragmentation,
// no extensions, and no attempt to be safe on a network you do not control.
// The page's side listens on localhost only, for that reason.
//
// `--probe` sends one `/probe` message to the page a few seconds after it
// connects, so the inbound half can be exercised without another machine.

import crypto from "node:crypto";
import dgram from "node:dgram";
import net from "node:net";

const WS_PORT = Number(process.argv[2] ?? 7778);
const UDP_PORT = Number(process.argv[3] ?? 10111);
const GUID = "258EAFA5-E914-47DA-95CA-C5AB0DC85B11";

// --- the smallest OSC encoder that can describe what arrives --------------

function readString(buf, at) {
  let end = at;
  while (end < buf.length && buf[end] !== 0) end++;
  const s = buf.slice(at, end).toString("utf8");
  return [s, at + (Math.floor((end - at) / 4) + 1) * 4];
}

/** Just enough to print what went past. Not a parser anyone should reuse. */
function describe(bytes) {
  try {
    const buf = Buffer.from(bytes);
    let [address, at] = readString(buf, 0);
    if (!address.startsWith("/")) return "(not a message)";
    const [tags, next] = readString(buf, at);
    at = next;
    const args = [];
    for (const t of tags.slice(1)) {
      if (t === "i") {
        args.push(buf.readInt32BE(at));
        at += 4;
      } else if (t === "f") {
        args.push(+buf.readFloatBE(at).toFixed(4));
        at += 4;
      } else if (t === "s") {
        const [s, n] = readString(buf, at);
        args.push(JSON.stringify(s));
        at = n;
      } else {
        args.push(`<${t}>`);
      }
    }
    return `${address} ${args.join(" ")}`;
  } catch {
    return "(undecodable)";
  }
}

function encode(address, args) {
  const parts = [];
  const pad = (b) => Buffer.concat([b, Buffer.alloc(4 - (b.length % 4 || 4))]);
  parts.push(pad(Buffer.from(address, "utf8")));
  parts.push(pad(Buffer.from("," + args.map((a) => (typeof a === "string" ? "s" : "f")), "utf8")));
  for (const a of args) {
    if (typeof a === "string") parts.push(pad(Buffer.from(a, "utf8")));
    else {
      const b = Buffer.alloc(4);
      b.writeFloatBE(a);
      parts.push(b);
    }
  }
  return Buffer.concat(parts);
}

// --- frames ---------------------------------------------------------------

function pack(host, port, osc) {
  const h = Buffer.from(host, "utf8");
  const out = Buffer.alloc(3 + h.length + osc.length);
  out[0] = h.length;
  h.copy(out, 1);
  out.writeUInt16BE(port, 1 + h.length);
  Buffer.from(osc).copy(out, 3 + h.length);
  return out;
}

function unpack(body) {
  if (body.length < 3) return null;
  const hostLen = body[0];
  if (body.length < 3 + hostLen) return null;
  return {
    host: body.slice(1, 1 + hostLen).toString("utf8"),
    port: body.readUInt16BE(1 + hostLen),
    osc: body.slice(3 + hostLen),
  };
}

/** One unmasked binary frame. Servers must not mask. */
function frame(payload) {
  const n = payload.length;
  const head =
    n < 126 ? Buffer.from([0x82, n]) : Buffer.from([0x82, 126, (n >> 8) & 0xff, n & 0xff]);
  return Buffer.concat([head, Buffer.from(payload)]);
}

// --- the two sockets ------------------------------------------------------

let client = null;
let sent = 0;
let received = 0;

const udp = dgram.createSocket("udp4");
udp.on("message", (msg, rinfo) => {
  received++;
  process.stdout.write(`in   ${rinfo.address}:${rinfo.port}  ${describe(msg)}\n`);
  client?.write(frame(pack(rinfo.address, rinfo.port, msg)));
});
udp.bind(UDP_PORT, "0.0.0.0", () => {
  process.stdout.write(`osc relay: udp on ${UDP_PORT}, ws on ${WS_PORT}\n`);
});

function onFrame(body) {
  const f = unpack(body);
  if (!f) return;
  sent++;
  process.stdout.write(`out  ${f.host}:${f.port}  ${describe(f.osc)}\n`);
  udp.send(Buffer.from(f.osc), f.port, f.host, (err) => {
    if (err) process.stdout.write(`     send failed: ${err.message}\n`);
  });
}

const server = net.createServer((sock) => {
  let buf = Buffer.alloc(0);
  let upgraded = false;

  sock.on("data", (chunk) => {
    buf = Buffer.concat([buf, chunk]);

    if (!upgraded) {
      const end = buf.indexOf("\r\n\r\n");
      if (end < 0) return;
      const head = buf.slice(0, end).toString("utf8");
      buf = buf.slice(end + 4);
      const key = /sec-websocket-key:\s*(\S+)/i.exec(head)?.[1];
      if (key === undefined) {
        sock.end("HTTP/1.1 400 Bad Request\r\n\r\n");
        return;
      }
      const accept = crypto.createHash("sha1").update(key + GUID).digest("base64");
      sock.write(
        "HTTP/1.1 101 Switching Protocols\r\n" +
          "Upgrade: websocket\r\nConnection: Upgrade\r\n" +
          `Sec-WebSocket-Accept: ${accept}\r\n\r\n`,
      );
      upgraded = true;
      client = sock;
      process.stdout.write("client connected\n");
      if (process.argv.includes("--probe")) {
        // Repeating: a page takes seconds to boot, and whoever is watching
        // wants the message AFTER the script's handler is in place.
        const tick = setInterval(() => {
          if (client === null) {
            clearInterval(tick);
            return;
          }
          client.write(frame(pack("127.0.0.1", 9999, encode("/probe", [1, "hello"]))));
          process.stdout.write("probe: sent /probe 1 hello\n");
        }, 3000);
        sock.on("close", () => clearInterval(tick));
      }
    }

    for (;;) {
      if (buf.length < 2) return;
      const opcode = buf[0] & 0x0f;
      const masked = (buf[1] & 0x80) !== 0;
      let len = buf[1] & 0x7f;
      let at = 2;
      if (len === 126) {
        if (buf.length < 4) return;
        len = buf.readUInt16BE(2);
        at = 4;
      } else if (len === 127) {
        sock.end();
        return;
      }
      const need = at + (masked ? 4 : 0) + len;
      if (buf.length < need) return;
      const mask = masked ? buf.slice(at, at + 4) : null;
      const body = Buffer.from(buf.slice(at + (masked ? 4 : 0), need));
      buf = buf.slice(need);
      if (mask) for (let i = 0; i < body.length; i++) body[i] ^= mask[i & 3];

      if (opcode === 0x8) {
        sock.end();
        return;
      }
      if (opcode === 0x9) {
        sock.write(Buffer.concat([Buffer.from([0x8a, body.length]), body]));
        continue;
      }
      if (opcode === 0x2) onFrame(body);
    }
  });

  sock.on("close", () => {
    if (client === sock) client = null;
    process.stdout.write(`client gone (${sent} out, ${received} in)\n`);
  });
  sock.on("error", () => {});
});

// localhost only. This forwards whatever it is given to wherever it is told,
// which is fine on your own machine and is not fine on a network.
server.listen(WS_PORT, "127.0.0.1");
