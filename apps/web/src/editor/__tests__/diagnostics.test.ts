import { describe, it, expect } from 'vitest';
import { EditorState } from '@codemirror/state';
import { diagnosticField, diagnosticMarks, openDiagnostic, setDiagnostics, setHiddenDiagnostics } from '../diagnostics';

const doc = 'one\ntwo\nthree\nfour\n';
const start = (problems: Parameters<typeof setDiagnostics.of>[0]) =>
  EditorState.create({ doc, extensions: diagnosticField }).update({ effects: setDiagnostics.of(problems) }).state;
const lines = (s: EditorState) => diagnosticMarks(s).map((m) => [s.doc.lineAt(m.pos).number, m.line, m.severity, m.problems.map((p) => p.message)]);

describe('diagnostics', () => {
  it('places one mark per line, an error outranking a warning there, and skips lines the file does not have', () => {
    const s = start([
      { line: 2, severity: 'warning', message: 'w' },
      { line: 2, severity: 'error', message: 'e' },
      { line: 2, severity: 'error', message: 'e' },
      { line: 4, severity: 'warning', message: 'x' },
      { line: 40, severity: 'error', message: 'gone' },
    ]);
    expect(lines(s)).toEqual([[2, 2, 'error', ['w', 'e']], [4, 4, 'warning', ['x']]]);
  });

  it('a mark goes with its line when lines are inserted above it, and keeps the line the typeset named', () => {
    let s = start([{ line: 3, severity: 'error', message: 'e' }]);
    s = s.update({ changes: { from: 0, insert: 'new\nnewer\n' } }).state;
    expect(lines(s)).toEqual([[5, 3, 'error', ['e']]]);
    // typing on the marked line keeps it there
    s = s.update({ changes: { from: s.doc.line(5).from, insert: 'x' } }).state;
    expect(lines(s)).toEqual([[5, 3, 'error', ['e']]]);
  });

  it('two marked lines joined into one keep one mark with both lines\' problems', () => {
    let s = start([{ line: 1, severity: 'warning', message: 'a' }, { line: 2, severity: 'error', message: 'b' }]);
    s = s.update({ changes: { from: s.doc.line(1).to, to: s.doc.line(2).from } }).state;
    expect(lines(s)).toEqual([[1, 1, 'error', ['a', 'b']]]);
  });

  it('a new list replaces the marks, and an empty one clears them and the open card', () => {
    let s = start([{ line: 1, severity: 'error', message: 'a' }]);
    s = s.update({ effects: openDiagnostic.of({ pos: 0, via: 'hover' }) }).state;
    expect(s.field(diagnosticField).open).not.toBeNull();
    s = s.update({ effects: setDiagnostics.of([{ line: 4, severity: 'warning', message: 'b' }]) }).state;
    expect(lines(s)).toEqual([[4, 4, 'warning', ['b']]]);
    expect(s.field(diagnosticField).open).toBeNull();
    s = s.update({ effects: setDiagnostics.of([]) }).state;
    expect(diagnosticMarks(s)).toEqual([]);
  });

  it('an ignored warning is left out where edits moved its line, never errors, and comes back when shown again', () => {
    let s = start([{ line: 2, severity: 'warning', message: 'w' }, { line: 3, severity: 'error', message: 'w' }]);
    s = s.update({ changes: { from: 0, insert: 'top\n' } }).state;
    s = s.update({ effects: setHiddenDiagnostics.of(['w']) }).state;
    expect(lines(s)).toEqual([[4, 3, 'error', ['w']]]);
    s = s.update({ effects: setHiddenDiagnostics.of([]) }).state;
    expect(lines(s)).toEqual([[3, 2, 'warning', ['w']], [4, 3, 'error', ['w']]]);
  });

  it('a card the keyboard opened closes when the caret leaves its line; one under the pointer stays', () => {
    let s = start([{ line: 2, severity: 'error', message: 'e' }]);
    const at = s.doc.line(2).from;
    s = s.update({ selection: { anchor: at }, effects: openDiagnostic.of({ pos: at, via: 'key' }) }).state;
    s = s.update({ selection: { anchor: at + 2 } }).state;
    expect(s.field(diagnosticField).open?.pos).toBe(at);
    s = s.update({ selection: { anchor: 0 } }).state;
    expect(s.field(diagnosticField).open).toBeNull();
    s = s.update({ effects: openDiagnostic.of({ pos: at, via: 'hover' }) }).state;
    s = s.update({ selection: { anchor: s.doc.length } }).state;
    expect(s.field(diagnosticField).open?.pos).toBe(at);
  });
});
