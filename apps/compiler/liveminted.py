"""minted's program for live pages, loaded once: started anew it takes a quarter
of a second, for each key.

live.c starts it from the engine, so it is confined as the engine is, through
latexminted.sh, which decides what it reads its settings from. Every request
runs in a copy of its own, one at a time, and nothing of it stays but the name
of the language: a copy is as new as a program just started, and the rules of
the languages in use are ready in it. Fd 0 carries the requests, each with a socket
for the exit code; when that closes first, the run that asked is no more.

A live run writes its files into a folder of its own (r.<run>), and the program
knows one output folder. So a request finds the run's temporary files there and
the run gets them back, with what the program made of them.
"""
import gc
import glob
import os
import re
import resource
import select
import shlex
import signal
import socket
import sys

WORK, OUT, PROJECT = (os.environ[f'ALDINE_LIVE_{n}'] for n in ('DIR', 'OUT', 'PROJECT'))
CPU_SECONDS = 15
LANGUAGES = 12

sys.path[:0] = glob.glob(os.path.join(glob.escape(os.path.dirname(os.path.realpath(sys.argv[1]))), '*.whl'))
from latexminted import cmdline, command_batch, command_config, command_highlight  # noqa: E402,F401
from latexminted.restricted import MintedTempRestrictedPath  # noqa: E402
import pygments.formatters.latex  # noqa: E402,F401
import pygments.styles.default  # noqa: E402,F401

# TeX's settings, which it asks kpsewhich for: asked once here, every copy has the answers.
MintedTempRestrictedPath(os.path.join(OUT, '_.data.minted')).writable_file()
MintedTempRestrictedPath(os.path.join(OUT, '_.data.minted')).readable_file()

read_bytes = MintedTempRestrictedPath.read_bytes


def newest(self):
    """A listed file as the editor has it, once its own place says that it may be read."""
    saved = read_bytes(self)
    rel = os.path.relpath(os.path.realpath(self), os.path.realpath(PROJECT))
    try:
        with open(os.path.join(WORK, 'text', rel.replace('/', '\\')), 'rb') as f:
            return f.read()
    except OSError:
        return saved


MintedTempRestrictedPath.read_bytes = newest


find_lexer = command_highlight.find_lexer_class_by_name
asked = []
ready = set()


def noting(name):
    asked.append(name)
    return find_lexer(name)


command_highlight.find_lexer_class_by_name = noting


def prepare(names):
    """Building the rules of a language takes most of the time a listing does. They stay with its class."""
    for name in names:
        if name in ready or len(ready) >= LANGUAGES:
            continue
        ready.add(name)
        try:
            find_lexer(name)()
        except Exception:
            pass  # there is none, which the copy has said


def move(a, b):
    for f in glob.glob(os.path.join(glob.escape(a), '_*.minted')):
        os.replace(f, os.path.join(b, os.path.basename(f)))


def work(run, args):
    folder = os.path.join(WORK, f'r.{run}')
    for f in glob.glob(os.path.join(glob.escape(OUT), '_*.minted')):  # of a request that was given up
        os.unlink(f)
    move(folder, OUT)
    sys.argv = ['latexminted', *args]
    try:
        cmdline.main()
        return 0
    except SystemExit as e:
        return e.code if isinstance(e.code, int) else 1 if e.code else 0
    finally:
        move(OUT, folder)


def answer(request, reply):
    run, command = request.decode('utf-8', 'surrogateescape').split('\n', 1)
    if not re.fullmatch(r'\d+', run):
        return 1, []
    ended, working = os.pipe()
    pid = os.fork()
    if not pid:
        code = 1
        try:
            os.close(ended)
            os.close(reply)
            os.close(0)
            resource.setrlimit(resource.RLIMIT_CPU, (CPU_SECONDS, CPU_SECONDS + 1))
            code = work(run, shlex.split(command))
            os.write(working, '\n'.join(asked[:LANGUAGES]).encode()[:4000])
        finally:
            os._exit(code & 255)
    os.close(working)
    names = b''
    if ended in select.select([ended, reply], [], [])[0]:
        names = os.read(ended, 4096)
    else:
        os.kill(pid, signal.SIGKILL)
    os.close(ended)
    return os.waitstatus_to_exitcode(os.waitpid(pid, 0)[1]) & 255, names.decode('utf-8', 'ignore').split('\n')


gc.freeze()
requests = socket.socket(fileno=0)
while True:
    request, fds, _, _ = socket.recv_fds(requests, 65536, 1)
    if not request:
        break
    for reply in fds:
        code, names = answer(request, reply)
        try:
            os.write(reply, bytes([code]))
        except OSError:
            pass  # nobody waits for it any more
        os.close(reply)
        prepare(filter(None, names))
