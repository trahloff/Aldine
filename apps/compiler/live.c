/* Live pages: an LD_PRELOAD layer around an unmodified TeX engine.
 *
 * While the engine typesets, the layer forks sleeping copies of it at line
 * ends of the sources ("snapshots"). To typeset an edit, a snapshot that has
 * not read the edited line yet is woken: it forks once more, that child takes
 * its own copies of the output files and runs on with the new text. After
 * each shipped page a run can fork a "finisher", which makes the engine end
 * the document there, so the page exists as an ordinary PDF with its fonts.
 *
 * Environment: ALDINE_LIVE_DIR (work folder), ALDINE_LIVE_OUT (the engine's
 * -output-directory), ALDINE_LIVE_SRC (the document's folder),
 * ALDINE_LIVE_PROJECT (the project's), all absolute, and ALDINE_LIVE_MINTED
 * (liveminted.py). Events go to fd 3, one line each. A command is a file
 * <dir>/c.<id> followed by SIGUSR1: the sandbox lets nothing make a FIFO.
 */
#define _GNU_SOURCE
#include <dlfcn.h>
#include <errno.h>
#include <fcntl.h>
#include <limits.h>
#include <poll.h>
#include <sched.h>
#include <signal.h>
#include <stdarg.h>
#include <stdio.h>
#include <stdio_ext.h>
#include <stdlib.h>
#include <string.h>
#include <sys/resource.h>
#include <sys/socket.h>
#include <sys/stat.h>
#include <sys/syscall.h>
#include <sys/wait.h>
#include <time.h>
#include <unistd.h>

#define EV 3
#define MAXF 4096
#define MAXO 512

static FILE *(*r_fopen)(const char *, const char *);
static int (*r_fclose)(FILE *), (*r_getc)(FILE *), (*r_ungetc)(int, FILE *), (*r_uflow)(FILE *), (*r_fseek)(FILE *, long, int), (*r_fseeko)(FILE *, off_t, int), (*r_fflush)(FILE *), (*r_putc)(int, FILE *), (*r_fputc)(int, FILE *);
static long (*r_ftell)(FILE *);
static void (*r_rewind)(FILE *);
static size_t (*r_fread)(void *, size_t, size_t, FILE *);
static size_t (*r_fwrite)(const void *, size_t, size_t, FILE *);
static int (*r_access)(const char *, int), (*r_system)(const char *);
static int (*r_remove)(const char *), (*r_rename)(const char *, const char *);

static char dir[PATH_MAX], out[PATH_MAX], srcdir[PATH_MAX], project[PATH_MAX];
static size_t outlen, projectlen;
static int on, xetex;

/* Every file opened so far, in order; those the document reads as text have a position. */
static struct file { char *path; FILE *f; long pos; char eof, text, wr, whole; char *end; long fill; } files[MAXF];
static int nfiles, over;
static struct file *last;

static char run[32] = "0", lineage[MAXO][32];
static int nlin = 1, nfonts, ships, snaps, holdat, finish, finishat, finishing, asked, lastc;
static double lastsnap, every = 40, spent0;
/* The first copies lie closer: a short document is over before the usual distance is reached once. */
#define EARLY 8
static char atpath[PATH_MAX]; static long atpos = -1; /* the line that changed; pages count from there */
static int nap;
static char serve[PATH_MAX], job[32]; /* xdvipdfmx: its input, and the page in hand */

static double now(clockid_t c) { struct timespec t; clock_gettime(c, &t); return t.tv_sec * 1e3 + t.tv_nsec / 1e6; }
static double cpu(void) { return spent0 + now(CLOCK_PROCESS_CPUTIME_ID); }

static void event(const char *fmt, ...) {
  char b[2048]; va_list a; va_start(a, fmt); int n = vsnprintf(b, sizeof b - 1, fmt, a); va_end(a);
  if (n > (int)sizeof b - 2) n = sizeof b - 2;
  b[n++] = '\n';
  if (write(EV, b, n) < 0) _exit(0);
}

/* The process goes on as the child of one that only collects it and its copies. */
static void alone(void) {
  /* programs the engine starts (epstopdf, kpsewhich) are none of ours */
  unsetenv("LD_PRELOAD");
  fcntl(EV, F_SETFD, FD_CLOEXEC);
  if (fork()) { close(EV); while (wait(NULL) > 0 || errno == EINTR); _exit(0); }
}

__attribute__((constructor)) static void init(void) {
  if (r_getc) return;
  r_fopen = dlsym(RTLD_NEXT, "fopen"); r_fclose = dlsym(RTLD_NEXT, "fclose"); r_getc = dlsym(RTLD_NEXT, "getc");
  r_ungetc = dlsym(RTLD_NEXT, "ungetc"); r_fflush = dlsym(RTLD_NEXT, "fflush"); r_putc = dlsym(RTLD_NEXT, "putc"); r_fputc = dlsym(RTLD_NEXT, "fputc");
  r_uflow = dlsym(RTLD_NEXT, "__uflow"); r_fseek = dlsym(RTLD_NEXT, "fseek"); r_fseeko = dlsym(RTLD_NEXT, "fseeko"); r_ftell = dlsym(RTLD_NEXT, "ftell"); r_rewind = dlsym(RTLD_NEXT, "rewind");
  r_access = dlsym(RTLD_NEXT, "access"); r_fwrite = dlsym(RTLD_NEXT, "fwrite"); r_fread = dlsym(RTLD_NEXT, "fread"); r_remove = dlsym(RTLD_NEXT, "remove"); r_rename = dlsym(RTLD_NEXT, "rename"); r_system = dlsym(RTLD_NEXT, "system");
  const char *d = getenv("ALDINE_LIVE_DIR"), *o = getenv("ALDINE_LIVE_OUT"), *s = getenv("ALDINE_LIVE_SRC");
  if (d && getenv("ALDINE_LIVE_SERVE")) {
    snprintf(dir, sizeof dir, "%s", d); snprintf(serve, sizeof serve, "%s/%s", dir, getenv("ALDINE_LIVE_SERVE"));
    alone();
    return;
  }
  if (!d || !o || !s) return;
  snprintf(dir, sizeof dir, "%s", d); snprintf(out, sizeof out, "%s", o); snprintf(srcdir, sizeof srcdir, "%s", s);
  snprintf(project, sizeof project, "%s", getenv("ALDINE_LIVE_PROJECT") ? getenv("ALDINE_LIVE_PROJECT") : srcdir);
  xetex = !!strstr(program_invocation_short_name, "xe");
  outlen = strlen(out); projectlen = strlen(project); on = 1;
  if (getenv("ALDINE_LIVE_RUN")) snprintf(run, sizeof run, "%s", getenv("ALDINE_LIVE_RUN"));
  strcpy(lineage[0], run);
  if (getenv("ALDINE_LIVE_EVERY")) every = atof(getenv("ALDINE_LIVE_EVERY"));
  if (getenv("ALDINE_LIVE_HOLD")) holdat = atoi(getenv("ALDINE_LIVE_HOLD"));
  alone();
  event("run %s %d 0 0 0", run, getpid());
}

/* The path below `base`, or NULL. */
static const char *below(const char *p, const char *base, size_t n) { return !strncmp(p, base, n) && p[n] == '/' ? p + n + 1 : NULL; }

/* `p` as an absolute path without "." and ".." steps. */
static void absolute(const char *p, char *b) {
  char t[PATH_MAX]; size_t n = 0;
  if (p[0] == '/') snprintf(t, sizeof t, "%s", p); else snprintf(t, sizeof t, "%s/%s", srcdir, p);
  for (char *q = t; *q;) {
    while (*q == '/') q++;
    size_t k = strcspn(q, "/");
    if (k == 2 && q[0] == '.' && q[1] == '.') { while (n && b[--n] != '/'); }
    else if (k && !(k == 1 && q[0] == '.')) { b[n++] = '/'; memcpy(b + n, q, k); n += k; }
    q += k;
  }
  b[n] = 0;
}

static unsigned long long fnv(const char *s, size_t n) {
  unsigned long long h = 14695981039346656037ULL;
  for (size_t i = 0; i < n; i++) h = (h ^ (unsigned char)s[i]) * 1099511628211ULL;
  return h;
}

/* One file name for a relative path; live.js makes the same one. */
static void flat(char *s) {
  size_t n = strlen(s);
  if (n > 200) snprintf(s, 40, "\\%016llx", fnv(s, n));
  else for (; *s; s++) if (*s == '/') *s = '\\';
}

/* Where the bytes of `path` are for this run: an output is in the folder of
 * the newest run of its lineage that wrote it, a source may have unsaved text. */
static const char *resolve(const char *path, char *b, int writing) {
  char a[PATH_MAX], q[PATH_MAX]; const char *r; struct stat st;
  absolute(path, a);
  if ((r = below(a, out, outlen))) {
    snprintf(q, sizeof q, "%s", r); flat(q);
    if (writing) { snprintf(b, PATH_MAX, "%s/r.%s/%s", dir, run, q); return b; }
    /* Only what this process wrote before the runs parted: a run that got further may have written more. */
    int mine = 0;
    for (int i = 0; i < nfiles && !mine; i++) mine = files[i].wr && !strcmp(files[i].path, a);
    if (!mine) { /* what a program made for this run (minted) */
      snprintf(b, PATH_MAX, "%s/r.%s/%s", dir, run, q);
      return stat(b, &st) ? path : b;
    }
    for (int i = nlin - 1; i >= 0; i--) {
      snprintf(b, PATH_MAX, "%s/r.%s/%s", dir, lineage[i], q);
      if (!stat(b, &st)) return b;
    }
    return path;
  }
  if (!writing && (r = below(a, project, projectlen))) {
    snprintf(q, sizeof q, "%s", r); flat(q);
    snprintf(b, PATH_MAX, "%s/text/%s", dir, q);
    if (!stat(b, &st)) return b;
  }
  return path;
}

/* A copy of this process as its sibling: the reaper (init) collects it, and
 * the engine's own system() and pclose() see no child they did not start. */
static pid_t copy(void) { return syscall(SYS_clone, CLONE_PARENT | SIGCHLD, 0, 0, 0, 0); }

/* minted's program, kept loaded for this process and all copies of it (liveminted.py); it ends when the last of them has.
 * Started when the document loads minted, so that no copy has to start its own. */
static int minted = -1;
static void startminted(void) {
  const char *script = getenv("ALDINE_LIVE_MINTED"); int s[2];
  if (minted != -1) return;
  minted = -2;
  if (!script || socketpair(AF_UNIX, SOCK_SEQPACKET | SOCK_CLOEXEC, 0, s)) return;
  pid_t p = copy();
  if (!p) {
    int n = open("/dev/null", O_RDWR);
    dup2(s[1], 0); dup2(n, 1); dup2(n, 2);
    syscall(SYS_close_range, 3, ~0U, 0); /* the events' among them: they end with the engine */
    setenv("ALDINE_MINTED_SERVES", script, 1);
    execlp("latexminted", "latexminted", (char *)NULL);
    _exit(127);
  }
  close(s[1]);
  if (p > 0) minted = s[0]; else close(s[0]);
}

/* The exit status of `latexminted <args>`, or -1 when nobody is there to run it. */
static int askminted(const char *args) {
  char text[8192], c[CMSG_SPACE(sizeof(int))] = {0}; unsigned char code; int s[2]; ssize_t k;
  int n = snprintf(text, sizeof text, "%s\n%s", run, args);
  startminted();
  if (minted < 0 || n >= (int)sizeof text || socketpair(AF_UNIX, SOCK_STREAM | SOCK_CLOEXEC, 0, s)) return -1;
  struct iovec v = {text, n};
  struct msghdr m = {.msg_iov = &v, .msg_iovlen = 1, .msg_control = c, .msg_controllen = sizeof c};
  struct cmsghdr *h = CMSG_FIRSTHDR(&m);
  h->cmsg_level = SOL_SOCKET; h->cmsg_type = SCM_RIGHTS; h->cmsg_len = CMSG_LEN(sizeof(int));
  memcpy(CMSG_DATA(h), &s[1], sizeof(int));
  k = sendmsg(minted, &m, MSG_NOSIGNAL);
  close(s[1]);
  if (k == n) while ((k = read(s[0], &code, 1)) < 0 && errno == EINTR);
  close(s[0]);
  if (k != 1) { close(minted); minted = -2; return -1; }
  return code << 8;
}

/* TeX has decided by now that the document may run it. */
int system(const char *cmd) {
  init();
  int r = on && cmd && !strncmp(cmd, "latexminted ", 12) ? askminted(cmd + 12) : -1;
  return r < 0 ? r_system(cmd) : r;
}

/* LuaTeX's fonts come from Lua: the code livedoc.js puts before the document opens this name with each font it defines. */
#define FONT "/aldine-live-font/"
static void serving(void);
FILE *fopen(const char *path, const char *mode) {
  init();
  if (serve[0]) { /* <name>.xdv in, <name>.pdf out: those of the page in hand */
    char b[PATH_MAX]; size_t n = strlen(serve) - 3;
    if (strncmp(path, serve, n)) return r_fopen(path, mode);
    if (!job[0]) serving();
    snprintf(b, sizeof b, "%s/j.%s.%s", dir, job, path + n);
    return r_fopen(b, mode);
  }
  if (!on || nfiles >= MAXF) { if (nfiles >= MAXF && !over++) event("over"); return r_fopen(path, mode); }
  if (!strncmp(path, FONT, sizeof FONT - 1)) { nfonts++; event("font %s %016llx", run, fnv(path, strlen(path))); errno = ENOENT; return NULL; }
  char b[PATH_MAX], a[PATH_MAX]; int wr = mode[0] != 'r';
  FILE *f = r_fopen(resolve(path, b, wr), mode);
  if (!f) return f;
  absolute(path, a);
  struct file *x = &files[nfiles++];
  memset(x, 0, sizeof *x);
  x->path = strdup(a); x->f = f; x->wr = wr;
  size_t n = strlen(a);
  if (!wr && n > 11 && !strcmp(a + n - 11, "/minted.sty")) startminted();
  if (!wr && n > 4 && !strcmp(a + n - 4, ".tfm")) { nfonts++; event("font %s %016llx", run, fnv(a, n)); }
  return f;
}

FILE *fopen64(const char *path, const char *mode) { return fopen(path, mode); }

static struct file *find(FILE *f) {
  if (last && last->f == f) return last;
  for (int i = nfiles - 1; i >= 0; i--) if (files[i].f == f) return last = &files[i];
  return NULL;
}

/* XeTeX has getc built in and calls only when a buffer is used up: __uflow.
 * So it is shown one line of the buffer at a time; `end` is where the buffer
 * ends in truth, `fill` that place in the file. */
static long where(struct file *x) { return x->end ? x->fill - (x->end - x->f->_IO_read_ptr) : x->pos; }
static void veil(FILE *f) { struct file *x = xetex && on ? find(f) : NULL; if (x && !x->wr) { x->end = f->_IO_read_end; x->fill = lseek(fileno(f), 0, SEEK_CUR); f->_IO_read_end = f->_IO_read_ptr; } }
static void unveil(FILE *f) { struct file *x = xetex && on ? find(f) : NULL; if (x && x->end) { f->_IO_read_end = x->end; x->end = NULL; } }

int fclose(FILE *f) { init(); if (on) { struct file *x = find(f); if (x) { x->pos = where(x); x->end = NULL; x->f = NULL; } last = NULL; } return r_fclose(f); }
int access(const char *p, int m) { init(); char b[PATH_MAX]; return r_access(on ? resolve(p, b, 0) : p, m); }
/* After a fatal error the engine deletes its PDF. Copies from before the error go on from the pages in it. */
int remove(const char *p) {
  init();
  if (!on) return r_remove(p);
  char b[PATH_MAX];
  size_t n = strlen(p);
  return n > 4 && !strcmp(p + n - 4, ".pdf") ? 0 : r_remove(resolve(p, b, 1));
}
int rename(const char *p, const char *q) { init(); char b[PATH_MAX], c[PATH_MAX]; return on ? r_rename(resolve(p, b, 1), resolve(q, c, 1)) : r_rename(p, q); }
int __xstat(int v, const char *p, struct stat *s) { init(); char b[PATH_MAX]; return stat(on ? resolve(p, b, 0) : p, s); }
int __xstat64(int v, const char *p, struct stat64 *s) { init(); char b[PATH_MAX]; return stat64(on ? resolve(p, b, 0) : p, s); } /* LuaTeX */

/* Files the process has open, with the offset its kernel handle had when the
 * snapshot was taken: parent and child share that offset afterwards. */
static off_t off[MAXF], pdfoff, logoff;
static int islog(const char *p) { size_t n = strlen(p); return n > 4 && !strcmp(p + n - 4, ".log"); }
static int ispdf(const char *p) { size_t n = strlen(p); return n > 4 && (!strcmp(p + n - 4, ".pdf") || !strcmp(p + n - 4, ".xdv")); }
static int isxdv(const char *p) { size_t n = strlen(p); return n > 4 && !strcmp(p + n - 4, ".xdv"); }
static void remember(void) { for (int i = 0; i < nfiles; i++) if (files[i].f) { files[i].pos = where(&files[i]); off[i] = lseek(fileno(files[i].f), 0, SEEK_CUR); if (files[i].wr && ispdf(files[i].path)) pdfoff = off[i]; if (files[i].wr && islog(files[i].path)) logoff = off[i]; } }

/* Own handles for everything: `keep` takes copies of what was written so far,
 * without it they go nowhere. The PDF and the log get a hole instead: nothing
 * reads them back, and they may be large. */
static void reopen(int keep) {
  char b[PATH_MAX], w[PATH_MAX];
  for (int i = 0; i < nfiles; i++) {
    struct file *x = &files[i]; int fd, nf;
    if (!x->f) continue;
    fd = fileno(x->f);
    if (!x->wr) {
      nf = open(resolve(x->path, b, 0), O_RDONLY | O_CLOEXEC);
      if (nf < 0) continue;
      if (x->text) {
        /* The buffer holds the old text, and stdio its idea of where that ended. */
        x->end = NULL; __fpurge(x->f); clearerr(x->f); x->f->_offset = -1; x->eof = 0;
        dup2(nf, fd); close(nf); lseek(fd, x->pos, SEEK_SET);
        continue;
      }
    } else {
      int pdf = ispdf(x->path);
      int lg = islog(x->path);
      if (!keep && !pdf && !lg) nf = open("/dev/null", O_WRONLY | O_CLOEXEC);
      else {
        if (finishing) snprintf(w, sizeof w, "%s/r.%s/%c.%d", dir, run, lg ? 'l' : 'p', ships); else resolve(x->path, w, 1);
        nf = open(w, O_RDWR | O_CREAT | O_TRUNC | O_CLOEXEC, 0644);
        if (nf >= 0 && !pdf && !lg) {
          int in = open(resolve(x->path, b, 0), O_RDONLY | O_CLOEXEC); /* still the parent's: ours is new and empty */
          for (int k = nlin - 2; in >= 0 && k >= 0; k--) { /* skip our own empty file */
            const char *r = below(x->path, out, outlen); char q[PATH_MAX]; snprintf(q, sizeof q, "%s", r ? r : x->path); flat(q);
            snprintf(b, sizeof b, "%s/r.%s/%s", dir, lineage[k], q);
            int p = open(b, O_RDONLY | O_CLOEXEC); if (p >= 0) { close(in); in = p; break; }
          }
          char buf[65536]; off_t left = off[i]; ssize_t k;
          while (left > 0 && (k = read(in, buf, left < (off_t)sizeof buf ? left : (off_t)sizeof buf)) > 0) { if (write(nf, buf, k) != k) break; left -= k; }
          if (in >= 0) close(in);
        }
      }
      if (nf < 0) continue;
    }
    lseek(nf, off[i], SEEK_SET); dup2(nf, fd); close(nf);
  }
}

/* What was read of the project's files up to here, -1 for one not read as text (a figure); an edit behind it leaves the snapshot valid. */
static void positions(const char *id) {
  char b[PATH_MAX]; snprintf(b, sizeof b, "%s/s.%s", dir, id);
  FILE *g = r_fopen(b, "w"); if (!g) return;
  for (int i = 0; i < nfiles; i++) if (!files[i].wr && below(files[i].path, project, projectlen)) fprintf(g, "%ld\t%d\t%s\n", files[i].whole ? -1 : files[i].pos, files[i].eof, files[i].path);
  r_fclose(g);
}

static void nothing(int s) { (void)s; }

static sigset_t held;
static void hold(void) { sigset_t s; signal(SIGUSR1, nothing); sigemptyset(&s); sigaddset(&s, SIGUSR1); sigprocmask(SIG_BLOCK, &s, &held); }
static void unhold(void) { sigprocmask(SIG_SETMASK, &held, NULL); }

/* Wait for one command line; the engine ends when nobody listens any more. Between hold() and unhold(). */
static void command(const char *id, char *line, size_t n) {
  char p[PATH_MAX]; snprintf(p, sizeof p, "%s/c.%s", dir, id);
  for (;;) {
    int fd = open(p, O_RDONLY | O_CLOEXEC);
    if (fd >= 0) { ssize_t k = read(fd, line, n - 1); close(fd); if (k > 0 && line[k - 1] == '\n') { line[k] = 0; r_remove(p); errno = 0; return; } } /* left at EINTR, the engine takes no end of file for one */
    struct pollfd q = {EV, 0, 0};
    if (ppoll(&q, 1, NULL, &held) > 0) _exit(0);
  }
}

/* xdvipdfmx has read its settings and the font maps, which takes ten times as long as a page: a copy of it makes each page. */
static void serving(void) {
  char line[64];
  hold();
  event("serve %d", getpid());
  for (;;) {
    command("serve", line, sizeof line);
    if (!copy()) {
      struct rlimit most = {15 + cpu() / 1000, 16 + cpu() / 1000}; /* also for the Ghostscript it may start, which outlives it when it is given up */
      setrlimit(RLIMIT_CPU, &most);
      unhold(); sscanf(line, "%31s", job); event("work %s %d", job, getpid());
      return;
    }
  }
}

static void reached(void);
/* 1 for the process that goes on, 0 for a copy of it that was woken and has its own orders. */
static int snapshot(void) {
  char id[64], line[PATH_MAX + 256], made[PATH_MAX];
  double c = cpu();
  snprintf(id, sizeof id, "%s-%d", run, ++snaps);
  remember(); positions(id);
  hold();
  pid_t p = copy();
  if (p) { unhold(); lastsnap = cpu(); return 1; }
  event("snap %s %d %d %.1f %d", id, getpid(), ships, c, nfonts); /* said by the copy: its run may be killed at any moment */
  for (;;) {
    command(id, line, sizeof line);
    if (line[0] == 'x') _exit(0);
    /* r <run> <hold after n pages> <finish> <nap> <position> <path>: the pages count from the position on, where
     * nap leaves a snapshot; with finish -1 the run ends once that is there */
    double t = now(CLOCK_MONOTONIC);
    if (copy()) continue;
    unhold();
    int used = 0; atpos = -1; atpath[0] = 0; holdat = 0; finish = 0; finishat = 0;
    char nr[32];
    if (sscanf(line, "r %31s %d %d %d %ld %n", nr, &holdat, &finish, &nap, &atpos, &used) < 5) _exit(0);
    snprintf(atpath, sizeof atpath, "%s", line + used); atpath[strcspn(atpath, "\n")] = 0;
    snprintf(run, sizeof run, "%s", nr);
    if (nlin < MAXO) strcpy(lineage[nlin++], run);
    snaps = 0; spent0 = c;
    snprintf(made, sizeof made, "%s/r.%s", dir, run); mkdir(made, 0755);
    reopen(1);
    lastsnap = cpu();
    event("run %s %d %ld %ld %.2f", run, getpid(), (long)pdfoff, (long)logoff, now(CLOCK_MONOTONIC) - t);
    for (int i = 0; i < nfiles; i++) if (files[i].f && files[i].pos == atpos && !strcmp(files[i].path, atpath)) { nap = 0; reached(); break; }
    return 0;
  }
}

static void reached(void) {
  atpos = -1;
  if (holdat) holdat += ships;
  if (nap && !snapshot()) return;
  if (finish < 0) { event("end %s", run); _exit(0); }
}

static void line(struct file *x) {
  if (atpos >= 0 && x->pos >= atpos && !strcmp(x->path, atpath)) reached();
  else if (finish < 0) return; /* going to a place to leave one copy there */
  else if (every > 0 && (!snaps || cpu() - lastsnap >= (snaps < EARLY ? every / 4 : every)) && below(x->path, project, projectlen)) snapshot();
}

int __uflow(FILE *f) {
  init();
  if (xetex && finishing && f == stdin) return getc(f);
  struct file *x = xetex && on ? find(f) : NULL;
  if (!x || x->wr) return r_uflow(f);
  if (!x->end) { x->end = f->_IO_read_end; x->fill = lseek(fileno(f), 0, SEEK_CUR); }
  f->_IO_read_end = x->end;
  x->text = 1;
  x->pos = where(x);
  /* a copy woken in there has an empty buffer and the new text */
  if (!finishing && (x->pos == 0 || (f->_IO_read_ptr > f->_IO_read_base && f->_IO_read_ptr[-1] == '\n'))) line(x);
  int c;
  if (f->_IO_read_ptr < f->_IO_read_end) c = (unsigned char)*f->_IO_read_ptr++;
  else {
    c = r_uflow(f);
    if (c == EOF) { x->eof = 1; x->end = NULL; return c; }
    x->end = f->_IO_read_end; x->fill = lseek(fileno(f), 0, SEEK_CUR);
  }
  char *n = c == '\n' ? f->_IO_read_ptr : memchr(f->_IO_read_ptr, '\n', f->_IO_read_end - f->_IO_read_ptr);
  if (n) f->_IO_read_end = c == '\n' ? n : n + 1;
  return c;
}
/* Read from place to place: a picture, though its header may have been read by letters. */
static void jumped(FILE *f) { if (on) { struct file *x = find(f); if (x && !x->wr) { x->whole = 1; x->text = 0; } } }
int fseek(FILE *f, long o, int w) { init(); jumped(f); unveil(f); int r = r_fseek(f, o, w); veil(f); return r; }
int fseeko64(FILE *f, off_t o, int w) { init(); jumped(f); unveil(f); int r = r_fseeko(f, o, w); veil(f); return r; }
void rewind(FILE *f) { init(); unveil(f); r_rewind(f); veil(f); }
long ftell(FILE *f) { init(); unveil(f); long r = r_ftell(f); veil(f); return r; }

int getc(FILE *f) {
  init();
  if (finishing && f == stdin) return "\nx"[asked = !asked];
  struct file *x = on ? find(f) : NULL;
  if (x && x->end) return f->_IO_read_ptr < f->_IO_read_end ? (unsigned char)*f->_IO_read_ptr++ : __uflow(f);
  int c = r_getc(f);
  if (!x || x->wr || x->whole) return c;
  x->text = 1;
  if (c == EOF) { x->eof = 1; return c; }
  x->pos++;
  if (c == '\n' && !finishing) line(x);
  return c;
}
int ungetc(int c, FILE *f) { init(); if (on) { struct file *x = find(f); if (x && !x->end) x->pos--; } return r_ungetc(c, f); }
int fgetc(FILE *f) { return getc(f); }
size_t fread(void *p, size_t n, size_t k, FILE *f) { init(); if (on) { struct file *x = find(f); if (x) x->whole = 1; } unveil(f); size_t r = r_fread(p, n, k, f); veil(f); return r; }

int putc(int c, FILE *f) { init(); lastc = c; return r_putc(c, f); }

int fputc(int c, FILE *f) { init(); if (f == stdout) lastc = c; return r_fputc(c, f); }

/* A finisher's PDF buffer reaches the file for the first time: everything of
 * the page is in it. The rest, the fonts, is written only when asked for. */
size_t fwrite(const void *p, size_t n, size_t k, FILE *f) {
  init();
  size_t r = r_fwrite(p, n, k, f);
  struct file *x;
  if (finishing == 1 && (x = find(f)) && x->wr && ispdf(x->path) && !isxdv(x->path)) {
    char id[64], line[256];
    finishing = 2;
    r_fflush(f);
    for (int i = 0; i < nfiles; i++) if (files[i].f && files[i].wr && islog(files[i].path)) r_fflush(files[i].f);
    snprintf(id, sizeof id, "%s.p%d", run, ships);
    hold();
    event("part %s %d %d %ld %ld", run, ships, getpid(), (long)pdfoff, (long)logoff);
    command(id, line, sizeof line);
    if (line[0] == 'x') _exit(0);
    unhold();
  }
  return r;
}

static void shipped(void) {
  char line[64];
  ships++;
  int show = atpos < 0 && finish > 0 && holdat && ships >= finishat; /* else nothing of the edit is on this page, or nobody looks at it */
  event("ship %s %d %.1f %d", run, ships, cpu(), show);
  if (atpos >= 0) return;
  if (show) {
    remember();
    if (!copy()) { finishing = 1; reopen(0); raise(SIGINT); return; }
  }
  if (holdat && ships >= holdat) {
    hold();
    event("hold %s %d", run, ships);
    command(run, line, sizeof line);
    unhold();
    if (line[0] == 'x') _exit(0);
    /* n <first> <last>: on to the pages the reader looks at, and hold again. */
    if (sscanf(line, "n %d %d", &finishat, &holdat) == 2 && holdat > ships) return;
    holdat = 0;
    if (nice(5) < 0) errno = 0; /* the rest of the document gives way to pages people wait for */
  }
}

/* The engine ends each page with "]" and then flushes the terminal. */
int fflush(FILE *f) { init(); int r = r_fflush(f); if (on && f == stdout && lastc == ']' && !finishing) { lastc = 0; shipped(); } return r; }

__attribute__((destructor)) static void fini(void) { if (on) { if (!finishing) { char id[64]; snprintf(id, sizeof id, "%s.end", run); positions(id); } event("%s %s %d %ld %ld", finishing ? "page" : "end", run, ships, (long)pdfoff, (long)logoff); } if (job[0]) event("made %s", job); }
