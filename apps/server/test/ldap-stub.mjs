/**
 * A small LDAP server for the tests, for what a real one does not do on
 * request: count binds, fail in the middle, answer with Active Directory's
 * codes, and misbehave around StartTLS. The suites against OpenLDAP and Samba
 * are in apps/e2e/signon-tests.
 */
import net from 'node:net';
import tls from 'node:tls';
import { BerReader, BerWriter, FilterParser } from 'ldapts';

const message = (id, tag, fill) => {
  const w = new BerWriter();
  w.startSequence(); w.writeInt(id); w.startSequence(tag); fill(w); w.endSequence(); w.endSequence();
  return w.buffer;
};
const result = (id, tag, code, text = '') => message(id, tag, (w) => { w.writeEnumeration(code); w.writeString(''); w.writeString(text); });
/** Presence, equality, and and or: the filters the tests use. */
const matches = (f, attrs) => {
  const kind = f.constructor.name;
  if (kind === 'AndFilter') return f.filters.every((x) => matches(x, attrs));
  if (kind === 'OrFilter') return f.filters.some((x) => matches(x, attrs));
  // ldapts does not read a presence filter's attribute; Aldine asks for (objectClass=*) only.
  if (kind === 'PresenceFilter') return true;
  const key = Object.keys(attrs).find((k) => k.toLowerCase() === f.attribute?.toLowerCase());
  if (!key) return false;
  if (kind !== 'EqualityFilter') throw new Error(`the stub does not know ${kind}`);
  return [attrs[key]].flat().some((v) => typeof v === 'string' && v.toLowerCase() === String(f.value).toLowerCase());
};
const norm = (dn) => dn.toLowerCase().replace(/\s*,\s*/g, ',');

/**
 * `entries`: [{ dn, password?, attrs: { name: string | string[] | Buffer } }].
 * `log`: every bind (dn, password) and search (base, filter as text) in order.
 * `on`: hooks that change an answer: bind(dn, password) → { code, text } | 'drop', startTls → { extra } | { code }.
 */
export function ldapStub({ entries, tls: credentials, implicitTls = false, on = {} }) {
  const stub = { log: [], entries, on, connections: 0 };
  const serve = (socket) => {
    stub.connections++;
    let buf = Buffer.alloc(0);
    let bound = '';
    socket.on('error', () => {});
    const data = (chunk) => {
      buf = Buffer.concat([buf, chunk]);
      for (;;) {
        const r = new BerReader(buf);
        if (buf.length < 2 || r.readSequence() === null || buf.length < r.offset + r.length) return;
        const end = r.offset + r.length;
        const msg = buf.subarray(0, end);
        buf = buf.subarray(end);
        handle(new BerReader(Buffer.from(msg)));
      }
    };
    const handle = (r) => {
      r.readSequence();
      const id = r.readInt();
      const op = r.readSequence();
      if (op === 0x60) {
        r.readInt();
        const dn = r.readString(), password = r.readString(0x80);
        stub.log.push({ op: 'bind', dn, password, secure: socket instanceof tls.TLSSocket || implicitTls });
        const hook = stub.on.bind?.(dn, password);
        if (hook === 'drop') return socket.destroy();
        const e = stub.entries.find((x) => norm(x.dn) === norm(dn) || x.bindNames?.includes(dn));
        // RFC 4513 5.1.2: a name with an empty password succeeds, as nobody.
        const ok = !password || (e?.password !== undefined && e.password === password);
        if (!hook && ok) bound = password ? dn : '';
        socket.write(hook ? result(id, 0x61, hook.code, hook.text) : result(id, 0x61, ok ? 0 : 49));
      } else if (op === 0x63) {
        const base = r.readString(), scope = r.readEnumeration();
        r.readEnumeration();
        const limit = r.readInt();
        r.readInt(); r.readBoolean();
        const filter = FilterParser.parse(r);
        stub.log.push({ op: 'search', base, filter: filter.toString(), bound });
        const hits = stub.entries.filter((e) => {
          const dn = norm(e.dn), b = norm(base);
          if (scope === 0 ? dn !== b : !(dn === b || dn.endsWith(`,${b}`))) return false;
          return matches(filter, e.attrs);
        });
        for (const e of limit ? hits.slice(0, limit) : hits) {
          socket.write(message(id, 0x64, (w) => {
            w.writeString(e.dn); w.startSequence();
            for (const [k, v] of Object.entries(e.attrs)) {
              w.startSequence(); w.writeString(k); w.startSequence(0x31);
              for (const x of [v].flat()) if (Buffer.isBuffer(x)) w.writeBuffer(x, 4); else w.writeString(x);
              w.endSequence(); w.endSequence();
            }
            w.endSequence();
          }));
        }
        socket.write(result(id, 0x65, limit && hits.length > limit ? 4 : 0));
      } else if (op === 0x77) {
        const hook = stub.on.startTls?.() ?? {};
        socket.off('data', data);
        socket.write(Buffer.concat([result(id, 0x78, hook.code ?? 0), hook.extra ?? Buffer.alloc(0)]));
        if (hook.code) return socket.on('data', data);
        const secure = new tls.TLSSocket(socket, { isServer: true, ...credentials });
        socket = secure;
        secure.on('error', () => {});
        secure.on('data', data);
      } else if (op === 0x42 || op === null) socket.end();
    };
    socket.on('data', data);
  };
  const server = implicitTls ? tls.createServer(credentials, serve) : net.createServer(serve);
  if (implicitTls) server.on('tlsClientError', () => {});
  stub.listen = () => new Promise((resolve) => server.listen(0, '127.0.0.1', () => { stub.port = server.address().port; resolve(stub); }));
  stub.close = () => new Promise((resolve) => { server.close(resolve); server.closeAllConnections?.(); });
  stub.binds = (dn) => stub.log.filter((l) => l.op === 'bind' && (!dn || norm(l.dn) === norm(dn)));
  return stub;
}
/** The bytes of a successful bind answer, for smuggling. */
export const bindOk = (id) => result(id, 0x61, 0);
