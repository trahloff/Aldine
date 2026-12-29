/* SPDX-License-Identifier: GPL-2.0-or-later */
/* What record.ch calls from tex.web; see record.c. */
#ifndef ALDINE_RECORD_H
#define ALDINE_RECORD_H
void aldtag(int);
void aldcopy(int, int);
void aldhold(int);
void aldrelease(void);
void aldsoft(int);
void aldev(int, int);
void aldef(int, int);
void aldlevel(void);
void aldcall(int);
void aldsetbox(int);
void aldboxed(int);
void aldusebox(int, int);
void aldflush(void);
void aldstream(int, int);
void aldship(int, int, int, int);
void aldmlist(int, int, int);
void aldend(void);
#endif
