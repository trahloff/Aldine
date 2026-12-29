#!/bin/sh
# What minted starts for each document: TeX's restricted shell allows it by name.
#
# latexminted runs Python files out of the project once a settings file names
# them, and looks for that file in HOME and TEXMFHOME, where a run may be able
# to write. It gets a folder only root can write instead; an image built on this
# one may put a .latexminted_config there. -I: no Python modules from HOME or
# the environment either.
#
# It reads files in the folder TeX runs in and in TEXMFOUTPUT. The second is the
# project's, so that a main file in a folder can list a file beside that folder.
#
# ALDINE_MINTED_SERVES: live.c's, for live pages (liveminted.py).
HOME=/etc/latexminted XDG_CONFIG_HOME= TEXMFHOME= TEXMFOUTPUT="${ALDINE_PROJECT_DIR:-$TEXMFOUTPUT}" \
  exec python3 -I ${ALDINE_MINTED_SERVES:+"$ALDINE_MINTED_SERVES"} /usr/local/lib/latexminted.py "$@"
