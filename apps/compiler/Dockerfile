# syntax=docker/dockerfile:1.7
# Two selectable TeX Live schemes (build arg TEXLIVE_SCHEME=medium|full):
#
#   medium (default) — scheme-medium plus the collections it leaves out that
#     papers reach for (pictures, latexextra, bibtexextra), the publisher
#     classes, the humanities, PSTricks, chess, and the Arabic/Persian,
#     Cyrillic, Greek and "other" script collections. CJK is the one family
#     left to full. About 5 GB on disk;
#     this is the published aldine-compiler:<version> image. Anything else:
#     `RUN tlmgr install <pkg>` in a derived image (README, "Need a package").
#   full — all of TeX Live preinstalled (~9 GB on disk). Every script and
#     language TeX Live supports compiles out of the box. Published as
#     aldine-compiler:<version>-full (ALDINE_TEXLIVE=-full in compose), or
#     built locally:
#       ALDINE_TEXLIVE_SCHEME=full docker compose --project-directory . -f deploy/docker-compose.full.yml up -d --build
#
# Both bases are pinned by digest. For medium the pin keeps tlmgr revisions
# reproducible (a floating tag makes the snapshot-repository date below drift
# out of sync and the build fail); its digest must be OLDER than the snapshot
# date, never newer. For full nothing is installed at build time, so the pin
# only makes a rebuild reproduce the same image. Each digest is the multi-arch
# index digest reported by
#   docker buildx imagetools inspect texlive/texlive:<tag>
# (the top-level "Digest:" line, not a per-platform manifest).
ARG TEXLIVE_SCHEME=medium

FROM texlive/texlive:latest-medium@sha256:0a5aa82d0d9d6e3b3a25f87e221ef61d7c077e83639ab5065cf298b1a01ec00c AS texlive-medium

# scheme-medium has no collection-pictures (pgfplots, tikz-cd), no
# collection-latexextra (~1900 packages: cleveref, todonotes, minted,
# standalone, …) and no collection-bibtexextra; the three add ~360 MB (docs
# and sources excluded). collection-publishers holds the journal and
# conference classes (elsarticle, IEEEtran, acmart, revtex4-2, agujournal,
# copernicus, …); langarabic makes xepersian/bidi/polyglossia compile
# (verified against a Persian document), then cyrillic/greek/other. A dated tlnet snapshot (not a random CTAN
# mirror) because live mirrors regularly lag the texlive image's revisions,
# which makes `tlmgr install` fail with "remote database is older than the
# local installation". Bump the date together with the base-image digest.
# The snapshot stays configured in the image, so a derived image's
# `tlmgr install` keeps working long after the release.
RUN tlmgr option repository https://texlive.info/tlnet-archive/2026/07/18/tlnet/ \
    && tlmgr update --self \
    && tlmgr install collection-pictures collection-latexextra collection-bibtexextra \
       collection-publishers collection-langarabic collection-langcyrillic \
       collection-langgreek collection-langother

# About 8 MB more: linguistics, critical editions, verse and law
# (collection-humanities: gb4e, qtree, reledmac, verse, …), PSTricks with its
# common packages, and chess and game theory. pst-plot and pst-eucl do
# not load without pstricks-add and pst-calculate, nor PSTricks in LuaLaTeX
# without luapstricks; TeX Live declares none of the three as needed. A step of
# its own, from the same snapshot: a word changed in the step above makes every
# instance download its 1.4 GB again.
#
# A paper in English that only loads ascmac, kotex (cjk-ko) or babel's Japanese
# needs these small packages, not the fonts of those languages.
#
# tlmgr reports success when downloads failed, and the cache would keep a layer
# without them. So everything named here, and all that the collections of both
# steps consist of, must be there; what is missing is asked for twice more.
RUN set -- collection-humanities \
       pstricks pst-node pst-plot pst-tools pst-text pst-tree pst-grad pst-coil \
       pst-3d pst-eps pst-fill pst-math pst-pdf auto-pst-pdf pst-arrow pst-func \
       pst-3dplot pst-pdgr pst-eucl pst-slpe pst-blur pst-optic pst-circ \
       pstricks-add pst-calculate luapstricks \
       skak skaknew chessboard chessfss xskak sgame \
       ascmac babel-japanese cjk-ko \
    && db="$(kpsewhich -var-value=TEXMFROOT)/tlpkg/texlive.tlpdb" \
    && missing() { \
         { printf '%s\n' "$@" collection-pictures collection-latexextra collection-bibtexextra \
             collection-publishers collection-langarabic collection-langcyrillic \
             collection-langgreek collection-langother; \
           sed -n '/^name collection-/,/^$/s/^depend //p' "$db"; } | sort -u > /tmp/named; \
         sed -n 's/^name //p' "$db" | sort | comm -23 /tmp/named -; rm /tmp/named; \
       } \
    && todo="$*" \
    && for try in 1 2 3; do \
         tlmgr install $todo; status=$?; \
         todo="$(missing "$@")"; \
         [ -n "$todo" ] || exit $status; \
         echo "try $try of 3: tlmgr did not install" $todo; \
         [ "$try" = 3 ] || sleep 30; \
       done; exit 1

FROM texlive/texlive:latest-full@sha256:4984977ccf5afe883cb382d0163f267de0d029d140bb7a9e8f4c19f0b781d57b AS texlive-full
# scheme-full already contains every CTAN package — nothing to install.

# Live pages (live.js): the layer loaded into the engines and xdvipdfmx. Built on an older Debian
# than TeX Live's, so that it needs no newer C library than the image has;
# no compiler goes into the image.
FROM debian:bookworm-slim@sha256:8fc23199a66929a35c183c2592c022cd5a99f07fd512fc0e1b9cee4b7329fe2c AS live
RUN apt-get update && apt-get install -y --no-install-recommends gcc libc6-dev && rm -rf /var/lib/apt/lists/*
COPY live.c /src/live.c
RUN gcc -O2 -Wall -Werror -Wno-format-truncation -shared -fPIC -o /src/live.so /src/live.c

# Accessible PDFs (access/README.md): pdfTeX with a recorder beside it, from the
# source of the TeX Live year the bases have, whose formats it loads. Same
# older Debian as above. (texlive.info, which has the same file, answers builders
# with a bot check.) Every other PDF comes from TeX Live's own pdfTeX.
FROM debian:bookworm-slim@sha256:8fc23199a66929a35c183c2592c022cd5a99f07fd512fc0e1b9cee4b7329fe2c AS recorder
# libasan8/libubsan1: record-fuzz.sh (run by build.sh) checks the recorder's
# memory-safety guards under AddressSanitizer before the engine is built.
RUN apt-get update && apt-get install -y --no-install-recommends gcc g++ make perl xz-utils ca-certificates curl libasan8 libubsan1 && rm -rf /var/lib/apt/lists/*
RUN mkdir /src && cd /src && for mirror in ftp.math.utah.edu/pub/tex ftp.tu-chemnitz.de/pub/tug; do \
      curl -fsSL --retry 2 --connect-timeout 20 --speed-limit 10000 --speed-time 60 --max-time 900 -o texlive-source.tar.xz \
        "https://$mirror/historic/systems/texlive/2026/texlive-20260301-source.tar.xz" \
      && echo 'cb120d314d3ceb23ac608af17ddd2c623afcf02331f400a0f25eead5b8ac1d70  texlive-source.tar.xz' | sha256sum -c && exit 0; \
    done; exit 1
COPY access/pdftex /src/pdftex
RUN mkdir /work && cd /work && /src/pdftex/build.sh /src/texlive-source.tar.xz /src/aldine-pdftex /src/pdftex-source.tar.xz && rm -rf /work

FROM texlive-${TEXLIVE_SCHEME} AS base

# Releases build with a registry cache (build-image.yml) that keeps every layer
# above this line, so an upgrade downloads TeX Live again only when a base
# digest or the tlmgr step changes. Everything from here down reruns on each
# release: build-image.yml passes the release version as PACKAGES_REFRESH, and
# a new value misses the cache at the RUN that uses it. Without that the apt
# layer would keep the nodejs of the first cached build and never pick up
# Debian's security fixes. Large, reproducible TeX Live steps go above this
# ARG; package installs go below it.
ARG PACKAGES_REFRESH=

# Node.js for the compile service wrapper. Encode::Locale for latexdiff: it
# loads the module to read any file option (--preamble, --config) given
# without --encoding, and TeX Live's Debian base does not carry it (#544).
RUN echo "packages as of: ${PACKAGES_REFRESH:-local build}" \
    && apt-get update && apt-get install -y --no-install-recommends nodejs libencode-locale-perl \
    && rm -rf /var/lib/apt/lists/*

# Warm biber's PAR self-extraction cache at build time. Cold extraction takes
# ~90s, which would blow the compile timeout on a user's very first biblatex
# compile — and the killed half-extracted cache then wedges every compile after.
# One cache directory for every user (root, aldine, the uid CI runs it as);
# each typeset runs biber from a fresh directory linked to it (parcache.js).
ENV PAR_GLOBAL_TEMP=/var/cache/biber
RUN mkdir -p /var/cache/biber && biber --version && chmod -R a+rX /var/cache/biber

# Ghostscript renders the page-1 thumbnails (thumbnail.js) and the pages the
# typeset-PDF check compares (pdfcheck.js). Both bases
# install it (texlive/texlive pulls it in for epstopdf); a base without it
# fails here instead of typesetting with no thumbnails.
RUN gs --version

# prlimit (util-linux) caps the PDF check's memory, buffers included (pdfcheck.js); the check refuses to
# run without it, so a base without it fails here instead.
RUN prlimit --version

# latexindent formats documents (format.js). Both bases ship it and the Perl
# modules it loads (YAML::Tiny, File::HomeDir); a base without them fails here
# instead of answering every Format document with "isn't available".
RUN latexindent --version

# Theorems that share a counter stop with an error under thmtools and LaTeX
# 2026-06-01. The script mends that, does nothing once TeX Live's thmtools works
# by itself, and fails here when its change no longer helps.
RUN --mount=type=bind,source=thmtools-sibling.sh,target=/tmp/thmtools-sibling.sh sh /tmp/thmtools-sibling.sh
# The same for the names cleveref gives theorems ("claim 1", not "?? 1"), which
# LaTeX 2026-06-01 loses under amsthm.
RUN --mount=type=bind,source=cleveref-names.sh,target=/tmp/cleveref-names.sh sh /tmp/cleveref-names.sh

# Restricted (partial) shell-escape: allow only the vetted whitelist (epstopdf,
# kpsewhich, bibtex, …) so EPS auto-conversion works and the epstopdf warning
# goes away — but arbitrary \write18 commands stay blocked. Same posture as
# Overleaf/TeX Live default; safe alongside the no-egress + dropped-caps sandbox.
RUN tlmgr conf texmf shell_escape p

# Of the programs that shell allows, tlmgr installs two outside PATH: minted's
# (through latexminted.sh) and memoize's. The other programs of the collections
# stay outside: TeX may not start them, and nothing here does. /usr/local/bin
# comes first in PATH: the full base has links of its own in /usr/bin.
COPY --chmod=0755 latexminted.sh /usr/local/bin/latexminted
RUN ln -s "$(kpsewhich -format=texmfscripts latexminted.py)" /usr/local/lib/latexminted.py \
    && ln -s "$(kpsewhich -format=texmfscripts memoize-extract.pl)" /usr/local/bin/memoize-extract.pl \
    && latexminted --version && memoize-extract.pl --version

# pdf.js for the typeset-PDF check (pdfcheck.js): the release tarball of the
# pdfjs-dist the app already depends on (package-lock.json), pinned by its
# SHA-256 and unpacked, not installed: the service stays free of npm. Keep the
# version and digest in step with package-lock.json when the deps audit bumps it.
ADD --checksum=sha256:1011b38553532d7078c59f26b15a471f8dae00f101b60e2add9b8511737a1ce0 \
    https://registry.npmjs.org/pdfjs-dist/-/pdfjs-dist-4.10.38.tgz /tmp/pdfjs-dist.tgz
RUN mkdir -p /srv/vendor/pdfjs \
    && tar -xzf /tmp/pdfjs-dist.tgz -C /srv/vendor/pdfjs --strip-components=1 \
       package/package.json package/LICENSE package/legacy/build/pdf.mjs package/legacy/build/pdf.worker.mjs \
       package/cmaps package/standard_fonts \
    && rm /tmp/pdfjs-dist.tgz

# The service runs as aldine (uid 10001, group 0); entrypoint.sh hands it the
# data volume. The app image uses the same uid: both write DATA_DIR.
RUN useradd --uid 10001 --gid 0 --create-home --home-dir /home/aldine --no-log-init --shell /usr/sbin/nologin aldine
# No setuid or setgid programs: nothing in the image may regain root.
RUN find / -xdev -type f -perm /6000 -exec chmod ug-s {} +
# LuaLaTeX and XeLaTeX build their font caches under $HOME on first use
# (about 15 s each); build them here for aldine, not on a user's first compile.
RUN mkdir /tmp/fontwarm && chown 10001:0 /tmp/fontwarm && cd /tmp/fontwarm \
    && printf '%s\n' '\documentclass{article}\usepackage{fontspec}\begin{document}x\end{document}' > w.tex \
    && setpriv --reuid=10001 --regid=0 --clear-groups env HOME=/home/aldine sh -c 'lualatex -interaction=batchmode w.tex && xelatex -interaction=batchmode w.tex' >/dev/null \
    && cd / && rm -r /tmp/fontwarm
COPY --chmod=0755 entrypoint.sh /usr/local/bin/aldine-entrypoint

WORKDIR /srv
COPY server.js catalog.js preamble.js record.js thumbnail.js format.js latexdiff.js sandbox.js sandbox.pl topfolder.js pdfcheck.js pdfcheck-child.js pdfcheck-engine.js parcache.js live.js livedoc.js livepdf.js livexdv.js liveminted.py ./
COPY --from=live /src/live.so ./
COPY access ./access
# The writer's programs, compiled (access/index.js). Node keeps them apart by the
# user who runs it, so aldine makes them, and then only root may change them.
# With nothing to write child.js says so and ends. The last run has to take what
# the first two left: the smoke tests run on one platform only, this on each.
RUN mkdir access/compiled && chown 10001:0 access/compiled \
    && for run in "access/child.js {}" "-e require('/srv/access/web.js');require('/srv/access/lua/record.js')"; do \
         setpriv --reuid=10001 --regid=0 --clear-groups env NODE_COMPILE_CACHE=/srv/access/compiled \
           node --max-old-space-size=1024 --max-semi-space-size=8 $run >/dev/null || exit 1; done \
    && test -n "$(find access/compiled -type f)" && chown -R root:root access/compiled && chmod -R u=rwX,go=rX access/compiled \
    && setpriv --reuid=10001 --regid=0 --clear-groups env NODE_COMPILE_CACHE=/srv/access/compiled NODE_DEBUG_NATIVE=COMPILE_CACHE \
         node --max-old-space-size=1024 --max-semi-space-size=8 access/child.js {} 2>&1 | grep -q 'access/tag.js was accepted'
# beside TeX Live's own pdfTeX, by whose place it finds the TeX tree; it must load that one's formats
RUN --mount=type=bind,from=recorder,source=/src,target=/recorder \
    dir="$(dirname "$(readlink -f "$(command -v pdftex)")")" && cp /recorder/aldine-pdftex "$dir/" \
    && cp /recorder/pdftex-source.tar.xz access/pdftex/source.tar.xz \
    && mkdir /tmp/recorder && cd /tmp/recorder \
    && printf '%s\n' '\documentclass{article}\begin{document}x\end{document}' > t.tex \
    && ALDINE_TAGS=t.tags "$dir/aldine-pdftex" -fmt=pdflatex -progname=pdflatex -interaction=batchmode t.tex >/dev/null \
    && tail -1 t.tags | grep -qx Z && cd / && rm -r /tmp/recorder
# server.js reports the scheme at GET /health; the ARG must be re-declared
# after FROM to be visible in this stage.
ARG TEXLIVE_SCHEME
RUN echo "${TEXLIVE_SCHEME}" > /srv/texlive-scheme
ENV PORT=4020 \
    COMPILER_BIND=0.0.0.0 \
    DATA_DIR=/data \
    openin_any=p \
    openout_any=p

EXPOSE 4020

LABEL org.opencontainers.image.source="https://github.com/trahloff/Aldine" \
      org.opencontainers.image.url="https://aldine.dev" \
      org.opencontainers.image.description="Aldine compiler: sandboxed TeX Live and latexmk compile service" \
      org.opencontainers.image.licenses="AGPL-3.0-only"
ENTRYPOINT ["aldine-entrypoint"]
CMD ["node", "server.js"]
