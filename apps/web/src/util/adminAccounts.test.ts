import { describe, expect, it } from 'vitest';
import type { AdminUserRow } from '../api';
import { filterAccounts, sortAccounts } from './adminAccounts';

const row = (id: string, name: string, extra: Partial<AdminUserRow> = {}): AdminUserRow => ({
  id, name, email: `${id}@uni.example`, signIn: 'Password', password: true, createdAt: '2026-01-01T00:00:00Z',
  admin: false, projects: 0, trashedProjects: 0, compileSecondsThisMonth: 0, ...extra,
});

const users = [
  row('a', 'Zoë Brandt', { createdAt: '2026-01-01T00:00:00Z', projects: 2, lastSeenAt: '2026-12-01T00:00:00Z', storageBytes: 10 }),
  row('b', 'José Ortega', { createdAt: '2026-03-01T00:00:00Z', projects: 9, storageBytes: 500 }),
  row('c', 'anna Kim', { createdAt: '2026-02-01T00:00:00Z', projects: 2, lastSeenAt: '2026-12-10T00:00:00Z', awaitingApproval: true }),
  row('d', 'Ben Lee', { createdAt: '2026-04-01T00:00:00Z', projects: 5, email: null }),
];
const ids = (us: AdminUserRow[]) => us.map((u) => u.id).join('');

describe('filterAccounts', () => {
  it('matches name and address, ignoring case and accents', () => {
    expect(ids(filterAccounts(users, 'jose'))).toBe('b');
    expect(ids(filterAccounts(users, 'ZOE'))).toBe('a');
    expect(ids(filterAccounts(users, 'c@uni'))).toBe('c');
  });
  it('needs every word, in any order', () => {
    expect(ids(filterAccounts(users, 'kim anna'))).toBe('c');
    expect(ids(filterAccounts(users, 'kim zoë'))).toBe('');
  });
  it('matches a further address too', () => {
    const more = [...users, row('e', 'Eve Park', { emails: [{ email: 'eve@lab.example', confirmed: true }] })];
    expect(ids(filterAccounts(more, 'lab.example'))).toBe('e');
  });
  it('keeps everyone for an empty query, and tolerates no address', () => {
    expect(ids(filterAccounts(users, '  '))).toBe('abcd');
    expect(ids(filterAccounts(users, 'ben'))).toBe('d');
  });
});

describe('sortAccounts', () => {
  it('without a sort: waiting first, then the server order', () => {
    expect(ids(sortAccounts(users, null))).toBe('cabd');
  });
  it('names A to Z regardless of case and accents', () => {
    expect(ids(sortAccounts(users, { key: 'name', desc: false }))).toBe('cdba');
    expect(ids(sortAccounts(users, { key: 'name', desc: true }))).toBe('cabd');
  });
  it('numbers and dates, with ties in the server order', () => {
    expect(ids(sortAccounts(users, { key: 'projects', desc: true }))).toBe('cbda');
    expect(ids(sortAccounts(users, { key: 'joined', desc: true }))).toBe('cdba');
  });
  it('never seen and no storage figure sort lowest', () => {
    expect(ids(sortAccounts(users, { key: 'seen', desc: true }))).toBe('cabd');
    expect(ids(sortAccounts(users, { key: 'storage', desc: false }))).toBe('cdab');
  });
});
