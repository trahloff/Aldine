/** The connection that claims projects on Postgres goes silent, as after a failover: a claim fails, and the next one asks on a new connection. */
import net from 'node:net';
import pg from 'pg';
import { check, eq } from './assert.mjs';
import { PgStore } from '../src/db/pg.ts';

const message = (type, body = Buffer.alloc(0)) => { const b = Buffer.alloc(5); b.write(type); b.writeInt32BE(4 + body.length, 1); return Buffer.concat([b, body]); };
const signedIn = Buffer.concat([message('R', Buffer.alloc(4)), message('Z', Buffer.from('I'))]);
let connections = 0, greet = true;
/** Signs in whoever comes, if that, and then says nothing. */
const silent = net.createServer((c) => { connections += 1; c.on('error', () => {}); c.once('data', () => { if (greet) c.write(signedIn); }); });
await new Promise((r) => silent.listen(0, '127.0.0.1', r));

const store = new PgStore(`postgres://x@127.0.0.1:${silent.address().port}/x`);
store.Client = pg.Client; // init() would ask the silent server for its schema
const answer = (id) => Promise.race([store.claimProject(id).then(() => 'claimed', () => 'failed'), new Promise((r) => setTimeout(r, 15_000, 'still waits'))]);

const from = Date.now();
eq(await Promise.all(['a', 'b', 'c'].map(answer)), ['failed', 'failed', 'failed'], 'a server that signs in and goes silent: every claim ends');
check(Date.now() - from < 14_000, 'after one wait, not one each');
eq(connections, 1, 'on one connection');
greet = false;
eq(await answer('a'), 'failed', 'one that does not even sign in');
eq(connections, 2, 'asked on a new connection');

console.log('pg-claims: all assertions passed');
process.exit(0);
