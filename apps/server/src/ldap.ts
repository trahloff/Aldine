import crypto from 'node:crypto';
import fs from 'node:fs';
import net from 'node:net';
import tls from 'node:tls';
import type { Client, Entry } from 'ldapts';
import type { OAuthProfile } from './oauth.js';

/**
 * Sign-in with a directory (OpenLDAP, Active Directory, 389 Directory Server,
 * FreeIPA): the person types their directory name and password in Aldine, a
 * service account finds their entry, and a bind as that entry checks the
 * password. The password is never stored and goes only to the directory.
 *
 * Settings are env-only, read on every call, and named as Overleaf Server Pro
 * names them without its OVERLEAF_ prefix (docs/LDAP.md has the table).
 *
 * The account subject is `ldap:<attribute>:<value>` from an attribute that
 * survives a rename (entryUUID, objectGUID), never the name or the address:
 * both are given to other people once someone leaves.
 */

export type LdapScope = 'base' | 'one' | 'sub';
export interface LdapConfig {
  servers: { host: string; port: number; tls: boolean; href: string }[];
  startTls: boolean;
  caPaths: string[];
  bindDn: string | null;
  bindCredentials: string | null;
  /** The entry's attribute to bind with, `dn` for its name. */
  bindProperty: string;
  /** Direct bind: the name to bind with, holding {{username}}. */
  userDn: string | null;
  searchBase: string | null;
  searchFilter: string;
  searchScope: LdapScope;
  idAtt: string | null;
  emailAtt: string;
  nameAtt: string | null;
  lastNameAtt: string | null;
  trustEmail: boolean;
  updateName: boolean;
  groupsAtt: string;
  groupDnProperty: string;
  groupSearchBase: string | null;
  groupSearchFilter: string | null;
  groupSearchScope: LdapScope;
  allowedGroups: string[];
  adminGroups: string[];
  adminAtt: { name: string; value: string } | null;
  timeoutMs: number;
  connectTimeoutMs: number;
  label: string;
  placeholder: string;
}

export const DEFAULT_LDAP_LABEL = 'Directory account';
const LOOPBACK = new Set(['localhost', '127.0.0.1', '::1']);
/** Attributes that name an entry for good, in the order they are looked for. */
const ID_ATTRIBUTES = ['entryUUID', 'objectGUID', 'ipaUniqueID', 'nsUniqueId'];
const USERNAME_MAX = 256;
const PASSWORD_MAX = 1024;
const ATT_RE = /^[A-Za-z][A-Za-z0-9.;-]{0,127}$/;

const on = (v: string | undefined): boolean => /^(1|true|yes|on)$/i.test(v?.trim() ?? '');
const text = (v: string | undefined): string | null => v?.trim() || null;
const list = (v: string | undefined): string[] => (v ?? '').split(';').map((s) => s.trim()).filter(Boolean);
const millis = (v: string | undefined, fallback: number): number => {
  const n = Number(v?.trim() || NaN);
  return Number.isFinite(n) && n > 0 ? Math.min(n, 60_000) : fallback;
};
const scope = (v: string | undefined): LdapScope => {
  const s = v?.trim().toLowerCase();
  return s === 'base' || s === 'one' ? s : 'sub';
};
/** One path, or a JSON array of paths as Overleaf writes it. */
function paths(v: string | undefined): string[] {
  const raw = v?.trim();
  if (!raw) return [];
  if (!raw.startsWith('[')) return [raw];
  try {
    const arr: unknown = JSON.parse(raw);
    return Array.isArray(arr) ? arr.filter((p): p is string => typeof p === 'string' && !!p.trim()) : [raw];
  } catch { return [raw]; }
}

function servers(raw: string): LdapConfig['servers'] | string {
  const out: LdapConfig['servers'] = [];
  for (const part of raw.split(/[\s,]+/).filter(Boolean)) {
    let u: URL;
    try { u = new URL(part); } catch { return 'LDAP_URL is not a URL like ldaps://ldap.example.org'; }
    if ((u.protocol !== 'ldap:' && u.protocol !== 'ldaps:') || !u.hostname) return 'LDAP_URL must start with ldaps:// or ldap:// and name a host';
    if (u.username || u.password) return 'LDAP_URL must not hold a name or password: use LDAP_BIND_DN and LDAP_BIND_CREDENTIALS';
    const secure = u.protocol === 'ldaps:';
    const host = u.hostname.replace(/^\[|\]$/g, '');
    out.push({ host, port: Number(u.port) || (secure ? 636 : 389), tls: secure, href: `${u.protocol}//${u.host}` });
  }
  return out;
}

/** The configuration with everything that keeps it from being used, null when LDAP_URL is unset. */
function read(env: NodeJS.ProcessEnv): { config: LdapConfig; problems: string[] } | null {
  const url = text(env.LDAP_URL);
  if (!url) return null;
  const problems: string[] = [];
  const s = servers(url);
  if (typeof s === 'string') problems.push(s);
  const adminAtt = text(env.LDAP_IS_ADMIN_ATT), adminValue = text(env.LDAP_IS_ADMIN_ATT_VALUE);
  const config: LdapConfig = {
    servers: typeof s === 'string' ? [] : s,
    startTls: on(env.LDAP_STARTTLS),
    caPaths: paths(env.LDAP_TLS_OPTS_CA_PATH),
    bindDn: text(env.LDAP_BIND_DN),
    bindCredentials: env.LDAP_BIND_CREDENTIALS || null,
    bindProperty: text(env.LDAP_BIND_PROPERTY) ?? 'dn',
    userDn: text(env.LDAP_USER_DN),
    searchBase: text(env.LDAP_SEARCH_BASE),
    searchFilter: text(env.LDAP_SEARCH_FILTER) ?? '(uid={{username}})',
    searchScope: scope(env.LDAP_SEARCH_SCOPE),
    idAtt: text(env.LDAP_ID_ATT),
    emailAtt: text(env.LDAP_EMAIL_ATT) ?? 'mail',
    nameAtt: text(env.LDAP_NAME_ATT),
    lastNameAtt: text(env.LDAP_LAST_NAME_ATT),
    trustEmail: env.LDAP_EMAIL_VERIFIED?.trim().toLowerCase() !== 'ignore',
    updateName: on(env.LDAP_UPDATE_USER_DETAILS_ON_LOGIN),
    groupsAtt: text(env.LDAP_GROUPS_ATT) ?? 'memberOf',
    groupDnProperty: text(env.LDAP_GROUP_DN_PROPERTY) ?? 'dn',
    groupSearchBase: text(env.LDAP_GROUP_SEARCH_BASE),
    groupSearchFilter: text(env.LDAP_GROUP_SEARCH_FILTER),
    groupSearchScope: scope(env.LDAP_GROUP_SEARCH_SCOPE),
    allowedGroups: list(env.LDAP_ALLOWED_GROUPS),
    adminGroups: list(env.LDAP_ADMIN_GROUPS).filter((g) => parseDn(g) !== null),
    adminAtt: adminAtt && adminValue ? { name: adminAtt, value: adminValue } : null,
    timeoutMs: millis(env.LDAP_TIMEOUT, 10_000),
    connectTimeoutMs: millis(env.LDAP_CONNECT_TIMEOUT, 5_000),
    label: (env.LDAP_LABEL || '').trim().slice(0, 60) || DEFAULT_LDAP_LABEL,
    placeholder: (env.LDAP_PLACEHOLDER || '').trim().slice(0, 60) || 'Username',
  };
  if (config.servers.some((x) => !x.tls && !LOOPBACK.has(x.host)) && !config.startTls && !on(env.LDAP_PLAINTEXT)) {
    problems.push('LDAP_URL is ldap:// without encryption, so passwords would cross the network readable: use ldaps://, or set LDAP_STARTTLS=1');
  }
  if (config.startTls && config.servers.some((x) => x.tls)) problems.push('LDAP_STARTTLS=1 is for ldap:// addresses; ldaps:// is encrypted from the start');
  if (config.bindDn && !config.bindCredentials) problems.push('LDAP_BIND_DN is set without LDAP_BIND_CREDENTIALS');
  if (!config.bindDn && config.bindCredentials) problems.push('LDAP_BIND_CREDENTIALS is set without LDAP_BIND_DN');
  if (config.userDn && !config.userDn.includes('{{username}}')) problems.push('LDAP_USER_DN has no {{username}}');
  const userDnIsDn = !!config.userDn && config.userDn.includes('=');
  if (!config.searchBase && !userDnIsDn) problems.push('LDAP_SEARCH_BASE is not set');
  if (!config.searchFilter.includes('{{username}}')) problems.push('LDAP_SEARCH_FILTER has no {{username}}, so it would find the same person for every name');
  if (!!config.groupSearchBase !== !!config.groupSearchFilter) problems.push('LDAP_GROUP_SEARCH_BASE and LDAP_GROUP_SEARCH_FILTER are only used together');
  if (config.groupSearchFilter && !config.groupSearchFilter.includes('{{dn}}')) problems.push('LDAP_GROUP_SEARCH_FILTER has no {{dn}}, so it would find the same groups for everybody');
  for (const [name, v] of [['LDAP_EMAIL_ATT', config.emailAtt], ['LDAP_NAME_ATT', config.nameAtt], ['LDAP_LAST_NAME_ATT', config.lastNameAtt], ['LDAP_ID_ATT', config.idAtt],
    ['LDAP_BIND_PROPERTY', config.bindProperty], ['LDAP_GROUPS_ATT', config.groupsAtt], ['LDAP_GROUP_DN_PROPERTY', config.groupDnProperty], ['LDAP_IS_ADMIN_ATT', config.adminAtt?.name ?? null]] as const) {
    if (v && !ATT_RE.test(v)) problems.push(`${name} is not an attribute name`);
  }
  return { config, problems };
}

export function ldapConfig(env: NodeJS.ProcessEnv = process.env): LdapConfig | null {
  const r = read(env);
  return r && !r.problems.length ? r.config : null;
}

/** Boot warnings: what keeps the sign-in off, and settings that do not do what they say. */
export function ldapConfigWarnings(env: NodeJS.ProcessEnv = process.env): string[] {
  const present = Object.keys(env).filter((k) => k.startsWith('LDAP_') && env[k]?.trim()).sort();
  if (!present.length) return [];
  const r = read(env);
  if (!r) return [`[aldine] LDAP sign-in is off: LDAP_URL is not set (found ${present.join(', ')})`];
  const out = r.problems.map((p) => `[aldine] LDAP sign-in is off: ${p}`);
  const c = r.config;
  if (/^(0|false|no|off)$/i.test(env.LDAP_TLS_OPTS_REJECT_UNAUTH?.trim() ?? '')) {
    out.push('[aldine] LDAP_TLS_OPTS_REJECT_UNAUTH=false is ignored: Aldine always checks the directory\'s certificate. Point LDAP_TLS_OPTS_CA_PATH at the certificate authority that signed it');
  }
  if (c.servers.some((x) => !x.tls && !LOOPBACK.has(x.host)) && !c.startTls && on(env.LDAP_PLAINTEXT)) {
    out.push('[aldine] WARNING: LDAP_PLAINTEXT=1 sends every password to the directory unencrypted. Use ldaps:// or LDAP_STARTTLS=1');
  }
  for (const p of c.caPaths) {
    try { fs.accessSync(p, fs.constants.R_OK); } catch { out.push(`[aldine] LDAP_TLS_OPTS_CA_PATH: cannot read ${p}; sign-in fails until it can be read`); }
  }
  for (const g of list(env.LDAP_ADMIN_GROUPS)) {
    if (parseDn(g) === null) out.push(`[aldine] LDAP_ADMIN_GROUPS: ignored ${JSON.stringify(g.slice(0, 80))}, because administrators need the group's full name, such as cn=aldine-admins,ou=groups,dc=example,dc=org`);
  }
  if (!!text(env.LDAP_IS_ADMIN_ATT) !== !!text(env.LDAP_IS_ADMIN_ATT_VALUE)) out.push('[aldine] LDAP_IS_ADMIN_ATT and LDAP_IS_ADMIN_ATT_VALUE are only used together');
  const ev = env.LDAP_EMAIL_VERIFIED?.trim().toLowerCase();
  if (ev && ev !== 'trust' && ev !== 'ignore') out.push(`[aldine] LDAP_EMAIL_VERIFIED=${JSON.stringify(ev.slice(0, 40))} is neither "trust" nor "ignore"; using "trust"`);
  return out;
}

/** The boot log line: servers, base and filter, never the service account's password. */
export function ldapBootLine(env: NodeJS.ProcessEnv = process.env): string | null {
  const c = ldapConfig(env);
  if (!c) return null;
  const how = c.userDn ? 'direct bind' : c.bindDn ? 'service account' : 'anonymous search';
  const groups = c.allowedGroups.length ? ` groups=${c.allowedGroups.join(';')}` : '';
  return `[aldine] LDAP sign-in: ${c.servers.map((s) => s.href).join(' ')}${c.startTls ? ' (StartTLS)' : ''} base=${c.searchBase ?? '-'} (${how})${groups}`;
}

/** Whether directory groups or attributes decide who is an administrator. */
export const ldapNamesAdmins = (env: NodeJS.ProcessEnv = process.env): boolean => {
  const c = ldapConfig(env);
  return !!c && (c.adminGroups.length > 0 || !!c.adminAtt);
};

/** A value inside a search filter (RFC 4515 section 3). */
export function escapeFilterValue(v: string): string {
  return v.replace(/[\\*()\u0000]/g, (c) => `\\${c.charCodeAt(0).toString(16).padStart(2, '0')}`);
}
/** A value inside a distinguished name (RFC 4514 section 2.4). */
export function escapeDnValue(v: string): string {
  const s = v.replace(/[\\"+,;<>=]/g, (c) => `\\${c}`).replace(/\u0000/g, '\\00');
  return s.replace(/^[ #]/, (c) => `\\${c}`).replace(/ $/, '\\ ');
}

/**
 * A DN as comparable text, or null when it is none: attribute types and
 * values in lower case, spaces around separators dropped, escapes resolved
 * and written one way. Two DNs are the same entry when these are equal.
 */
export function parseDn(dn: string): string | null {
  const rdns: string[][] = [[]];
  let i = 0;
  const ws = () => { while (dn[i] === ' ') i++; };
  if (!dn.trim()) return null;
  for (;;) {
    ws();
    const eq = dn.indexOf('=', i);
    if (eq < 0) return null;
    const type = dn.slice(i, eq).trim().toLowerCase();
    if (!/^(oid\.)?[a-z0-9][a-z0-9.-]*$/.test(type)) return null;
    i = eq + 1;
    ws();
    const bytes: number[] = [];
    let keep = 0; // length up to the last character that is not an unescaped space
    let sep = '';
    for (; i < dn.length; i++) {
      const c = dn[i];
      if (c === '\\') {
        const hex = /^[0-9a-f]{2}/i.exec(dn.slice(i + 1));
        if (hex) { bytes.push(parseInt(hex[0], 16)); i += 2; } else if (i + 1 < dn.length) { bytes.push(...Buffer.from(dn[++i])); } else return null;
        keep = bytes.length;
      } else if (c === ',' || c === ';' || c === '+') { sep = c; i++; break; } else {
        const cp = String.fromCodePoint(dn.codePointAt(i)!);
        bytes.push(...Buffer.from(cp));
        i += cp.length - 1;
        if (c !== ' ') keep = bytes.length;
      }
    }
    if (!keep) return null;
    const value = Buffer.from(bytes.slice(0, keep)).toString('utf8').normalize('NFKC').toLowerCase();
    rdns[rdns.length - 1].push(`${type.replace(/^oid\./, '')}=${escapeDnValue(value)}`);
    if (!sep) break;
    if (sep !== '+') rdns.push([]);
  }
  return rdns.map((r) => r.sort().join('+')).join(',');
}

/** The value of a DN's first `cn=`, in lower case. */
function cnOf(dn: string): string | null {
  const m = parseDn(dn);
  const first = m?.split(/(?<!\\)[,+]/)[0];
  return first?.startsWith('cn=') ? first.slice(3) : null;
}

/** Whether the person is in one of `wanted`: an entry holding `=` is a DN and
 *  must match whole, any other is compared with the groups' common names. */
export function inGroup(groups: string[], wanted: string[]): boolean {
  const dns = new Set(groups.map(parseDn).filter(Boolean));
  const names = new Set(groups.map((g) => cnOf(g) ?? escapeDnValue(g.trim().normalize('NFKC').toLowerCase())));
  return wanted.some((w) => { const dn = parseDn(w); return dn ? dns.has(dn) : names.has(escapeDnValue(w.normalize('NFKC').toLowerCase())); });
}

/** The person cannot sign in: a wrong name or password, or an account the directory refuses. */
export class LdapRefused extends Error {
  /** `counted`: a guess that failed, so it stays on the failure counter. */
  constructor(message: string, readonly counted = true) { super(message); }
}
/** Too many wrong passwords for this entry: the directory is not asked. */
export class LdapTooMany extends Error {
  constructor(readonly waitMs: number) { super('Too many failed sign-ins to this account'); }
}
/** The directory or its configuration failed; says nothing about the person. */
export class LdapUnavailable extends Error {}

const WRONG = 'Incorrect username or password';
const NOT_WORKING = 'Sign-in with the directory is not working right now. Tell the administrator of this server.';
const NOT_REACHABLE = 'The directory cannot be reached right now. Try again in a moment.';

type Ldapts = typeof import('ldapts');
let library: Promise<Ldapts> | null = null;
async function ldapts(): Promise<Ldapts> {
  library ??= import('ldapts');
  try { return await library; } catch {
    library = null;
    console.error('[aldine] LDAP_URL is set but ldapts is not installed');
    throw new LdapUnavailable(NOT_WORKING);
  }
}

const once = <T extends net.Socket>(socket: T, event: 'connect' | 'secureConnect', ms: number, what: string): Promise<T> => new Promise((resolve, reject) => {
  const finish = (err?: Error) => {
    clearTimeout(timer);
    socket.off(event, ok); socket.off('error', finish); socket.off('close', closed);
    if (!err) return resolve(socket);
    socket.on('error', () => {});
    socket.destroy();
    reject(err);
  };
  const ok = () => finish();
  const closed = () => finish(new Error(`${what}: connection closed`));
  const timer = setTimeout(() => finish(new Error(`${what}: no answer within ${Math.round(ms / 1000)} seconds`)), ms);
  socket.on(event, ok); socket.on('error', finish); socket.on('close', closed);
});

/** LDAPMessage { 1, ExtendedRequest { 1.3.6.1.4.1.1466.20037 } } (RFC 4511 section 4.14.1). */
const STARTTLS_REQUEST = Buffer.concat([Buffer.from([0x30, 0x1d, 0x02, 0x01, 0x01, 0x77, 0x18, 0x80, 0x16]), Buffer.from('1.3.6.1.4.1.1466.20037')]);

/**
 * Asks for TLS on a plain connection. Nothing may follow the answer before
 * the handshake: bytes a man in the middle appends there would otherwise be
 * read later as if they had come through TLS. ldapts keeps such bytes, and
 * reconnects in the clear when the connection drops, so the socket it gets
 * is upgraded here and it may not open another.
 */
function requestStartTls(socket: net.Socket, lib: Ldapts, ms: number): Promise<void> {
  return new Promise((resolve, reject) => {
    let buf = Buffer.alloc(0);
    const finish = (err?: Error) => {
      clearTimeout(timer);
      socket.off('data', data); socket.off('error', finish); socket.off('close', closed);
      if (!err) { socket.pause(); return resolve(); }
      socket.on('error', () => {});
      socket.destroy();
      reject(err);
    };
    const closed = () => finish(new Error('StartTLS: connection closed'));
    const data = (chunk: Buffer) => {
      buf = Buffer.concat([buf, chunk]);
      if (buf.length > 4096) return finish(new Error('StartTLS: unexpected answer'));
      const reader = new lib.BerReader(buf);
      let status: number | null;
      let end: number;
      try {
        if (reader.readSequence(0x30) === null) return;
        end = reader.offset + reader.length;
        if (buf.length < end) return;
        if (reader.readInt() !== 1 || reader.readSequence(0x78) === null) return finish(new Error('StartTLS: unexpected answer'));
        status = reader.readEnumeration();
      } catch { return finish(new Error('StartTLS: unexpected answer')); }
      if (buf.length !== end) return finish(new Error('StartTLS: data after the answer'));
      if (status !== 0) return finish(new Error(`StartTLS: refused by the directory (result ${status})`));
      finish();
    };
    const timer = setTimeout(() => finish(new Error('StartTLS: no answer')), ms);
    socket.on('data', data); socket.on('error', finish); socket.on('close', closed);
    socket.write(STARTTLS_REQUEST);
  });
}

async function dial(c: LdapConfig, s: LdapConfig['servers'][number], lib: Ldapts): Promise<net.Socket> {
  const ca = c.caPaths.length ? c.caPaths.map((p) => fs.readFileSync(p)) : undefined;
  const secure: tls.ConnectionOptions = { host: s.host, ...(net.isIP(s.host) ? {} : { servername: s.host }), ...(ca ? { ca } : {}), rejectUnauthorized: true };
  if (s.tls) return once(tls.connect({ ...secure, port: s.port }), 'secureConnect', c.connectTimeoutMs, 'TLS');
  const plain = await once(net.connect({ host: s.host, port: s.port }), 'connect', c.connectTimeoutMs, 'connect');
  if (!c.startTls) return plain;
  await requestStartTls(plain, lib, c.connectTimeoutMs);
  return once(tls.connect({ ...secure, socket: plain }), 'secureConnect', c.connectTimeoutMs, 'TLS');
}

/** Runs `work` on the first server that can be reached. */
async function withClient<T>(c: LdapConfig, work: (client: Client, lib: Ldapts) => Promise<T>): Promise<T> {
  const lib = await ldapts();
  let socket: net.Socket | null = null;
  for (const s of c.servers) {
    try { socket = await dial(c, s, lib); break; } catch (err: any) {
      const hint = err?.code === 'ERR_TLS_CERT_ALTNAME_INVALID' ? '. LDAP_URL must use a name the directory\'s certificate is made out to'
        : /^(DEPTH_ZERO|SELF_SIGNED|UNABLE_TO_)/.test(err?.code ?? '') ? '. If the directory uses its own certificate authority, point LDAP_TLS_OPTS_CA_PATH at that certificate' : '';
      console.warn(`[aldine] LDAP: ${s.href} failed: ${err?.code ? `${err.code} ` : ''}${err?.message ?? err}${hint}`);
    }
  }
  if (!socket) throw new LdapUnavailable(NOT_REACHABLE);
  const only = socket;
  let used = false;
  const client = new lib.Client({
    url: 'ldap://directory',
    timeout: c.timeoutMs,
    createConnection: ((() => {
      if (used) throw new Error('the connection to the directory was lost');
      used = true;
      return only;
    }) as unknown) as typeof net.connect,
  });
  try { return await work(client, lib); } finally {
    await client.unbind().catch(() => {});
    only.destroy();
  }
}

/** An attribute's values as text, whatever case the server writes its name in. */
function values(entry: Entry, name: string): string[] {
  if (name.toLowerCase() === 'dn') return [entry.dn];
  const key = Object.keys(entry).find((k) => k !== 'dn' && k.toLowerCase() === name.toLowerCase());
  const v = key ? entry[key] : undefined;
  return (Array.isArray(v) ? v : v === undefined ? [] : [v]).map((x) => (Buffer.isBuffer(x) ? x.toString('utf8') : String(x))).filter(Boolean);
}

/** Active Directory's GUID text form: its first three groups are little-endian. */
function guidText(b: Buffer): string {
  const h = Buffer.concat([Buffer.from(b.subarray(0, 4)).reverse(), Buffer.from(b.subarray(4, 6)).reverse(), Buffer.from(b.subarray(6, 8)).reverse(), b.subarray(8)]).toString('hex');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

/** The entry's stable account subject, or null when it has no such attribute. */
export function subjectOf(entry: Entry, c: Pick<LdapConfig, 'idAtt' | 'searchBase'>): string | null {
  const raw = (name: string): string | null => {
    const key = Object.keys(entry).find((k) => k !== 'dn' && k.toLowerCase() === name.toLowerCase());
    const v = key ? entry[key] : undefined;
    const vals = Array.isArray(v) ? v : v === undefined ? [] : [v];
    if (vals.length !== 1 || !vals[0].length) return null;
    const one = vals[0];
    if (name.toLowerCase() === 'objectguid') return Buffer.isBuffer(one) && one.length === 16 ? guidText(one) : null;
    const s = Buffer.isBuffer(one) ? one.toString('hex') : one.trim();
    return s && s.length <= 255 ? s : null;
  };
  if (c.idAtt && !ID_ATTRIBUTES.some((a) => a.toLowerCase() === c.idAtt!.toLowerCase())) {
    const v = raw(c.idAtt);
    // Such a value is unique only within its directory.
    const where = crypto.createHash('sha256').update(parseDn(c.searchBase ?? '') ?? '').digest('base64url').slice(0, 16);
    return v ? `ldap:${c.idAtt.toLowerCase()}@${where}:${v}` : null;
  }
  for (const a of c.idAtt ? [c.idAtt] : ID_ATTRIBUTES) {
    const v = raw(a);
    if (v) return `ldap:${a.toLowerCase()}:${v.toLowerCase()}`;
  }
  return null;
}

const clean = (s: string | undefined, max: number) => (s ?? '').replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, max);

/** The profile an entry gives. Exported for tests. */
export function profileOf(entry: Entry, groups: string[], subject: string, username: string, c: LdapConfig): OAuthProfile {
  const mail = clean(values(entry, c.emailAtt)[0], 254);
  const email = c.trustEmail && /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(mail) ? mail : null;
  const configured = [c.nameAtt, c.lastNameAtt].filter((a): a is string => !!a).map((a) => clean(values(entry, a)[0], 100)).filter(Boolean).join(' ');
  const given = clean(values(entry, 'givenName')[0], 100), sn = clean(values(entry, 'sn')[0], 100);
  const name = configured || clean(values(entry, 'displayName')[0], 100) || (given && sn ? `${given} ${sn}` : '') || clean(values(entry, 'cn')[0], 100) || clean(username, 100);
  const namesAdmins = c.adminGroups.length > 0 || !!c.adminAtt;
  const admin = inGroup(groups, c.adminGroups) || (!!c.adminAtt && values(entry, c.adminAtt.name).includes(c.adminAtt.value));
  return { email, name: clean(name, 100), subject, ...(namesAdmins ? { admin } : {}), ...(c.updateName ? { updateName: true } : {}) };
}

/**
 * Asked once the entry is known and before its password is tried. `key`
 * names the entry (or an unknown name as it was typed) for the failure
 * counter; it throws LdapTooMany to refuse. The answer's `clear` forgets the failures
 * after a correct password, `forgive` takes back one that was no guess.
 */
export type LdapGate = (key: string, subject: string | null) => Promise<{ clear(): Promise<void>; forgive(): Promise<void> }>;

/** Result codes of a bind that refuse the person: inappropriateAuthentication, invalidCredentials, constraintViolation, insufficientAccessRights, unwillingToPerform. */
const REFUSED = new Set([48, 49, 19, 50, 53]);

/** What Active Directory adds to invalidCredentials, as text for the person; null keeps the general answer. */
function adReason(message: string): string | null {
  const code = /\bdata ([0-9a-f]{3})\b/i.exec(message)?.[1]?.toLowerCase();
  if (code === '532' || code === '773') return 'Your directory password has expired. Change it at your institution, then sign in here with the new one.';
  if (code === '533' || code === '701') return 'Your directory account is disabled or has expired. Ask your institution\'s IT service.';
  return null;
}

async function bindAs(client: Client, name: string, password: string): Promise<void> {
  try { await client.bind(name, password); } catch (err: any) {
    if (!REFUSED.has(err?.code)) throw err;
    const why = adReason(String(err?.message ?? ''));
    if (why || err.code !== 49) console.warn(`[aldine] LDAP: ${JSON.stringify(name.slice(0, 200))} was refused: result ${err.code} ${JSON.stringify(String(err?.message ?? '').slice(0, 200))}`);
    throw new LdapRefused(why ?? WRONG, !why);
  }
}

async function findEntry(client: Client, c: LdapConfig, username: string, base: string, filter: string, sc: LdapScope): Promise<Entry | null> {
  const attributes = [...new Set([...(c.idAtt ? [c.idAtt] : ID_ATTRIBUTES), c.emailAtt, c.nameAtt, c.lastNameAtt, 'givenName', 'sn', 'displayName', 'cn', c.groupsAtt,
    c.bindProperty, c.groupDnProperty, c.adminAtt?.name].filter((a): a is string => !!a && a.toLowerCase() !== 'dn'))];
  const { searchEntries } = await client.search(base, {
    scope: sc, filter, sizeLimit: 2, timeLimit: Math.ceil(c.timeoutMs / 1000), attributes,
    explicitBufferAttributes: ['objectGUID', 'objectguid', 'OBJECTGUID', 'objectGuid'],
  });
  if (searchEntries.length > 1) {
    console.warn(`[aldine] LDAP: LDAP_SEARCH_FILTER matches more than one entry for ${JSON.stringify(username)}, so nobody is signed in: ${searchEntries.map((e) => JSON.stringify(e.dn)).join(', ')}`);
    return null;
  }
  return searchEntries[0] ?? null;
}

async function groupsFor(client: Client, c: LdapConfig, entry: Entry): Promise<string[]> {
  const groups = values(entry, c.groupsAtt);
  if (!c.groupSearchBase || !c.groupSearchFilter) return groups;
  const member = values(entry, c.groupDnProperty)[0];
  if (!member) return groups;
  const { searchEntries } = await client.search(c.groupSearchBase, {
    scope: c.groupSearchScope, filter: c.groupSearchFilter.replaceAll('{{dn}}', () => escapeFilterValue(member)), attributes: ['cn'], timeLimit: Math.ceil(c.timeoutMs / 1000), paged: true,
  });
  return [...groups, ...searchEntries.map((e) => e.dn)];
}

/** The typed name as the failure counter and the directory see it, or null when it can be nobody's. */
export function cleanUsername(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const s = raw.trim();
  return s && s.length <= USERNAME_MAX && !/[\u0000-\u001f\u007f]/.test(s) ? s : null;
}

/** Checks a typed name and password at the directory and gives the person's profile. */
export async function ldapSignIn(rawName: unknown, password: unknown, gate: LdapGate): Promise<OAuthProfile> {
  const c = ldapConfig();
  if (!c) throw new LdapUnavailable('Sign-in with a directory is not configured');
  // RFC 4513 section 5.1.2: a bind with a name and an empty password succeeds as nobody.
  if (typeof rawName !== 'string' || typeof password !== 'string' || !rawName.trim() || !password) throw new LdapRefused('Enter your username and password', false);
  const username = cleanUsername(rawName);
  if (!username || password.length > PASSWORD_MAX || password.includes('\0')) throw new LdapRefused(WRONG, false);
  try {
    return await withClient(c, (client) => (c.userDn ? direct(client, c, username, password, gate) : viaSearch(client, c, username, password, gate)));
  } catch (err: any) {
    if (err instanceof LdapRefused || err instanceof LdapUnavailable || err instanceof LdapTooMany) throw err;
    console.warn(`[aldine] LDAP sign-in failed: ${err?.code !== undefined ? `result ${err.code} ` : ''}${String(err?.message ?? err).slice(0, 300)}`);
    throw new LdapUnavailable(NOT_WORKING);
  }
}

function admitted(entry: Entry, groups: string[], username: string, c: LdapConfig): OAuthProfile {
  const subject = subjectOf(entry, c);
  if (!subject) {
    console.warn(`[aldine] LDAP: ${JSON.stringify(entry.dn)} has none of ${(c.idAtt ? [c.idAtt] : ID_ATTRIBUTES).join(', ')} that the service account may read. Name an attribute that never changes in LDAP_ID_ATT`);
    throw new LdapUnavailable(NOT_WORKING);
  }
  if (c.allowedGroups.length && !inGroup(groups, c.allowedGroups)) {
    throw new LdapRefused('Your account is not in a group that may use this Aldine instance. Ask the administrator for access.', false);
  }
  return profileOf(entry, groups, subject, username, c);
}

const unknownKey = (username: string) => `name:${username.normalize('NFKC').toLowerCase()}`;
const entryKey = (entry: Entry) => `dn:${parseDn(entry.dn) ?? entry.dn.toLowerCase()}`;

/** Runs a bind under the gate: a directory that fails has not refused anyone. */
async function guarded(client: Client, name: string, password: string, g: Awaited<ReturnType<LdapGate>>): Promise<void> {
  try { await bindAs(client, name, password); } catch (err) {
    if (!(err instanceof LdapRefused) || !err.counted) await g.forgive();
    throw err;
  }
  await g.clear();
}

async function viaSearch(client: Client, c: LdapConfig, username: string, password: string, gate: LdapGate): Promise<OAuthProfile> {
  if (c.bindDn) {
    try { await client.bind(c.bindDn, c.bindCredentials!); } catch (err: any) {
      if (REFUSED.has(err?.code)) {
        console.error(`[aldine] LDAP: the directory refused LDAP_BIND_DN with LDAP_BIND_CREDENTIALS (result ${err.code})`);
        throw new LdapUnavailable(NOT_WORKING);
      }
      throw err;
    }
  }
  const entry = await findEntry(client, c, username, c.searchBase!, c.searchFilter.replaceAll('{{username}}', () => escapeFilterValue(username)), c.searchScope);
  if (!entry) {
    await gate(unknownKey(username), null);
    throw new LdapRefused(WRONG);
  }
  const g = await gate(entryKey(entry), subjectOf(entry, c));
  let groups: string[], bindName: string | undefined;
  try {
    groups = await groupsFor(client, c, entry);
    bindName = values(entry, c.bindProperty)[0];
    if (!bindName) console.warn(`[aldine] LDAP: ${JSON.stringify(entry.dn)} has no ${c.bindProperty} (LDAP_BIND_PROPERTY)`);
  } catch (err) { await g.forgive(); throw err; }
  if (!bindName) { await g.forgive(); throw new LdapUnavailable(NOT_WORKING); }
  await guarded(client, bindName, password, g);
  return admitted(entry, groups, username, c);
}

async function direct(client: Client, c: LdapConfig, username: string, password: string, gate: LdapGate): Promise<OAuthProfile> {
  const isDn = c.userDn!.includes('=');
  // A bind name that is no DN has no escaping, so what could change its meaning is refused.
  if (!isDn && /[@\\/\s"]/.test(username)) throw new LdapRefused(WRONG, false);
  const name = c.userDn!.replaceAll('{{username}}', () => (isDn ? escapeDnValue(username) : username));
  const g = await gate(isDn ? `dn:${parseDn(name) ?? name.toLowerCase()}` : unknownKey(username), null);
  await guarded(client, name, password, g);
  const entry = isDn
    ? await findEntry(client, c, username, name, '(objectClass=*)', 'base')
    : await findEntry(client, c, username, c.searchBase!, c.searchFilter.replaceAll('{{username}}', () => escapeFilterValue(username)), c.searchScope);
  if (!entry) {
    console.warn(`[aldine] LDAP: ${JSON.stringify(name.slice(0, 200))} signed in but cannot read its own entry`);
    throw new LdapUnavailable(NOT_WORKING);
  }
  const groups = await groupsFor(client, c, entry);
  // The filter may find another person than the one who signed in (a login
  // name that equals someone else's principal name), so the entry's own bind decides.
  if (!isDn) await guarded(client, entry.dn, password, await gate(entryKey(entry), subjectOf(entry, c)));
  return admitted(entry, groups, username, c);
}
