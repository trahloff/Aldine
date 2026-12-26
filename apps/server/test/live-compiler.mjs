/** A stand-in for the compiler's live routes: it records what it is told, and the test writes the frames. */
import http from 'node:http';

export async function liveCompiler() {
  const c = { opens: [], edits: [], looks: [], streams: [], available: true, editDelayMs: 0, refuse: null };
  const server = http.createServer((req, res) => {
    let raw = '';
    req.on('data', (d) => { raw += d; });
    req.on('end', async () => {
      const body = raw ? JSON.parse(raw) : {};
      const json = (code, o) => { res.writeHead(code, { 'content-type': 'application/json' }); res.end(JSON.stringify(o)); };
      if (req.url === '/health') return json(200, { ok: true, ...(c.available === null ? {} : { live: { available: c.available } }) });
      if (req.url === '/live/open') {
        if (c.refuse) return json(400, { ok: false, error: c.refuse });
        c.opens.push(body);
        const s = { ended: false, send(head, pdf = Buffer.alloc(0)) { res.write(frame(head, pdf)); }, raw(b) { res.write(b); }, close() { res.end(); } };
        res.on('close', () => { s.ended = true; });
        c.streams.push(s);
        res.writeHead(200, { 'content-type': 'application/octet-stream' });
        res.flushHeaders();
        s.send({ type: 'state', state: 'starting' });
        return undefined;
      }
      if (req.url === '/live/edit') { c.edits.push(body); if (c.editDelayMs) await new Promise((r) => setTimeout(r, c.editDelayMs)); return json(200, { ok: true }); }
      if (req.url === '/live/look') { c.looks.push(body); return json(200, { ok: true }); }
      if (req.url === '/compile') return json(200, { ok: true, pdf: '.aldine-out/main.pdf', pdfFresh: true, log: '', errors: [], durationMs: 1 });
      return json(404, {});
    });
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  c.url = `http://127.0.0.1:${server.address().port}`;
  c.stop = () => { server.closeAllConnections(); server.close(); };
  return c;
}

export function frame(head, body = Buffer.alloc(0)) {
  const h = Buffer.from(JSON.stringify(head));
  const b = Buffer.alloc(8 + h.length + body.length);
  b.writeUInt32BE(h.length, 0);
  h.copy(b, 4);
  b.writeUInt32BE(body.length, 4 + h.length);
  body.copy(b, 8 + h.length);
  return b;
}
