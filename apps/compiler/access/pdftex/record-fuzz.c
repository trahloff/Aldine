/* SPDX-License-Identifier: GPL-2.0-or-later */
/*
 * A standalone memory-safety harness for record.c, built with
 * AddressSanitizer + UBSan by record-fuzz.sh. record.c normally compiles
 * inside pdfTeX with all of tex.web's globals; here they are stubbed and the
 * hooks are driven with hostile states that pdfTeX would otherwise have to
 * produce. It is not the engine: it over-approximates, so a clean run means
 * record.c itself keeps within the arrays it is given.
 */
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
typedef int integer, halfword;
typedef unsigned short quarterword;
typedef struct { struct { halfword RH, LH; } v; struct { quarterword B0, B1; } u; } twohalves;
typedef struct { quarterword b0, b1, b2, b3; } fourquarters;
typedef union { twohalves hh; fourquarters qqqq; integer cint; double gr; } memoryword;
typedef struct { int statefield, indexfield, startfield, locfield, limitfield, namefield; } instaterecord;
int iniversion = 0, memmax, strptr, eqtbtop, himemmin, memend, inputptr, line = 5, inopen = 0;
int scannerstatus = 0, curlevel = 1, pdfptr = 0, fontptr = 0, paramptr = 16;
int *strstart, *linestack, *fullsourcefilenamestack, *paramstack, *fontname;
char *strpool;
memoryword *zmem, *zeqtb;
twohalves *hash;
instaterecord curinput, *inputstack;
#include <pdftexdir/record.h>
#include <pdftexdir/record.c>

#define LINK(p) zmem[p].hh.v.RH
#define INFO(p) zmem[p].hh.v.LH
#define TYPE(p) zmem[p].hh.u.B0
#define SUBTYPE(p) zmem[p].hh.u.B1
static int top;
static int node(int type) { int p = top; top += 8; TYPE(p) = type; SUBTYPE(p) = 0; LINK(p) = ALD_NULL; INFO(p) = 0; return p; }

static void setup(void) {
  memmax = 1 << 22; himemmin = memmax / 2; memend = memmax - 8; eqtbtop = 100000; strptr = 3; paramptr = 16;
  zmem = calloc(memmax + 2, sizeof(memoryword));
  zeqtb = calloc(eqtbtop + 2, sizeof(memoryword));
  hash = calloc(eqtbtop + 2, sizeof(twohalves));
  strstart = calloc(strptr + 2, sizeof(int));
  strpool = calloc(256, 1);
  fontname = calloc(8, sizeof(int));
  paramstack = calloc(64, sizeof(int));
  inputstack = calloc(4, sizeof(instaterecord));
  fullsourcefilenamestack = calloc(8, sizeof(int));
  linestack = calloc(8, sizeof(int));
}

int main(int argc, char **argv) {
  FILE *started = getenv("STARTED_FILE") ? fopen(getenv("STARTED_FILE"), "w") : NULL;
  if (started) fclose(started);
  int mode = argc > 1 ? atoi(argv[1]) : 0, arg = argc > 2 ? atoi(argv[2]) : 1000;
  setup();
  setenv("ALDINE_TAGS", getenv("TAGS_FILE") ? getenv("TAGS_FILE") : "/dev/null", 1);
  curinput.statefield = 1; curinput.namefield = 20;
  top = 16;
  if (mode == 0) { /* a math list with `arg` lists in each other */
    int inner = ALD_NULL;
    for (int d = 0; d < arg; d++) { int p = node(16); LINK(p + 1) = 3; INFO(p + 1) = inner; inner = p; }
    aldmlist(inner, 0, 1);
  } else if (mode == 4) { /* boxes filled, asked for and copied in any order, `arg` steps of it */
    static const int boxes[] = { 0, 1, 7, 255, 32767, 32768, -1, 1 << 30 };
    const char *w = "usebox"; int n = (int)strlen(w), nodes[64];
    unsigned seed = arg;
    memcpy(strpool, w, n); strstart[1] = 0; strstart[2] = n;
    hash[600].v.RH = 1;
    for (int i = 0; i < 64; i++) { nodes[i] = i % 4 == 3 ? himemmin + 8 + i : node(i % 4 == 0 ? 8 : i % 4 == 1 ? 2 : 0); aldtag(nodes[i]); }
    for (int i = 0; i < arg; i++) {
      int what = (seed = seed * 1103515245u + 12345u) >> 16, box = boxes[what / 16 % 8], from = nodes[what / 128 % 64], to = nodes[what / 512 % 64];
      switch (what % 8) {
        case 0: aldcall(600); break;
        case 1: aldsetbox(box); break;
        case 2: aldboxed(box); break;
        case 3: aldev("CMcmPp"[what / 16 % 6], 0); break;
        case 4: aldusebox(box, 0); break;               /* begun, and perhaps never done */
        case 5: aldusebox(box, 1); break;               /* done, and perhaps never begun */
        case 6: aldusebox(box, 0); aldcopy(to, from); aldcopy(from, to); aldusebox(box, 1); break;
        default: aldusebox(box, 0); aldusebox(box, 1);  /* a void box */
      }
    }
  } else { /* a parameter's token read from a level with a hostile limit field; mode 1: the level is a macro's, 2: it is not, 3: the token's link is no node */
    const char *w = "section"; int n = (int)strlen(w);
    memcpy(strpool, w, n); strstart[1] = 0; strstart[2] = n;
    hash[600].v.RH = 1;
    int q = himemmin + 1; INFO(q) = 5 * 256 + 9; LINK(q) = mode == 3 ? arg : ALD_NULL;
    for (int i = 0; i < 64; i++) paramstack[i] = i < paramptr ? q + 1 : memmax * 4;
    INFO(q + 1) = 'x' + 11 * 256; LINK(q + 1) = ALD_NULL;
    curinput.statefield = 0; curinput.indexfield = mode == 2 ? 3 : ALD_MACRO; curinput.locfield = q; curinput.limitfield = arg; scannerstatus = 0;
    aldcall(600);
  }
  aldend();
  fprintf(stderr, "ok mode=%d arg=%d\n", mode, arg);
  return 0;
}
