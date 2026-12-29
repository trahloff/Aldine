# How typesets are kept apart

LaTeX is a programming language, and a document can try to read any file its
typesetting program can. All projects of an Aldine server lie in one data
volume, so the compiler confines every program it runs on a project's files
to that project. The Linux kernel enforces this (Landlock); it does not
depend on TeX's own settings.

A typeset can

- read the system folders: programs, TeX Live, fonts;
- read and write its own project, and a home and temporary folder of its own
  that are deleted afterwards.

It cannot open or list another project's files, write to them, or make
symbolic links. Linux 6.7 and later also refuses it every TCP connection, the
compiler's own port included; use such a kernel when people who do not trust
each other share a server. LuaLaTeX's font cache is
kept per project, in `.aldine-out`.

Accessible PDFs are made the same way. The extra typeset is confined like any
other, and the program that reads the PDF and writes the tags runs in a
process of its own that sees only the project, under a limit of memory and
time (`ACCESSIBLE_MEM_MB`, 1536, and `ACCESSIBLE_TIMEOUT_MS`, 300000). The
accessible web page is written in that process too. It is made in a throwaway
copy of the project; LuaLaTeX's font cache is copied from the project into
that copy and new files in it back, never to another project. Links are not
copied.

## Is it on?

The compiler's first log line says `sandbox=landlock` or `sandbox=none`:

```bash
docker compose logs compiler | grep sandbox=
```

When it is off, the compiler logs a warning with the reason, and on a server
with accounts the page `/admin` shows it too.

It needs Linux 5.13 or later with Landlock switched on, on the machine Docker
runs on. Current Debian, Ubuntu, Fedora and Arch have it. Some systems do not:
AWS Fargate, several NAS systems, and kernels built without it. To check:

```bash
cat /sys/kernel/security/lsm    # the list must contain "landlock"
```

If the kernel has it and the list does not, add `landlock` to the `lsm=`
kernel parameter and restart the machine. A Docker older than 23 may also
block it.

## Without it

Aldine still typesets by default, unconfined, so that an update does not stop
a server from working. Then **anyone who can typeset can read every project
on that server**. That makes no difference if you use Aldine alone or everyone
may read everything. Otherwise move the server to a machine with Landlock, or
give each group its own server.

With `COMPILE_SANDBOX=require` nothing is typeset there instead. People can
write, and read the reason in place of the PDF; the compiler's log and `/admin`
say it too.

| `COMPILE_SANDBOX` (compiler container) | |
|---|---|
| `auto` (default) | Confine when the kernel can; otherwise typeset unconfined and warn |
| `require` | Typeset nothing unless it is confined. Recommended when people who do not trust each other share a server |
| `off` | Never confine |

`COMPILE_SANDBOX_READ` names more folders typesets may read, separated by
colons: fonts or a texmf tree mounted outside `/usr`, `/etc`, `/opt` and
`/var/lib`. The data folder is never included.

Running the compiler from a checkout, without the image: biber as TeX Live
ships it unpacks itself into the temporary folder and runs from there, which
is refused. Set `COMPILE_SANDBOX=off` if you work alone, or use the image.

## Programs a document starts

TeX runs only the programs its restricted shell names: `kpsewhich`, `bibtex`,
`epstopdf` and a few more. Two of them are `latexminted`, which colours code
for `minted`, and `memoize-extract.pl`. They are confined like TeX itself.

`latexminted` can run Python files of a project (custom lexers) once a settings
file allows it. The image reads that file only from
`/etc/latexminted/.latexminted_config`, which no typeset can write. It is not
there by default, so no project's Python runs. To allow a lexer for everyone,
add the file in an image built on ours, with the lexer's name and SHA-256 as
[minted describes](https://ctan.org/pkg/minted).

## What it does not cover

- The kernel does not check changes to a file's timestamps and permissions,
  and before Linux 6.2 not truncation either. TeX offers a document no way to
  truncate a file, and either needs the other project's id.
- Whether a file exists, and its size and date, can still be asked for by
  its exact path. Project ids are random and cannot be listed.
- People with access to the same project share it: a collaborator's document
  can read all of that project, its git history included.
