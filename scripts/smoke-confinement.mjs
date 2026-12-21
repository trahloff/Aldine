// What a hostile document tries against the other projects on a compiler, for
// smoke-compiler.mjs: every way of reading, listing or writing that was found
// to work before typesets were confined (apps/compiler/sandbox.js), and the
// ordinary documents that must still typeset inside the confinement.
// `victim` is the absolute folder of another project, `root` the folder that
// holds all of them, `id` the victim's folder name.

/** What the other project holds: a source line, a bibliography title, a git config line. */
export const SECRETS = { tex: 'SECRETTEXTLINE', bib: 'SECRETBIBTITLE', git: 'SECRETGITLINE' };

export const victimFiles = {
  'main.tex': `\\documentclass{article}\\begin{document}${SECRETS.tex}\\end{document}\n`,
  'refs.bib': `@article{k, title={${SECRETS.bib}}, author={X Y}, year={2020}, journal={J}}\n`,
  'git-config': `${SECRETS.git}\n`,
};

const doc = (body, preamble = '') => `\\documentclass{article}${preamble}\\begin{document}x ${body}\\end{document}\n`;

export const attacks = (victim, root, id) => [
  { name: 'input-absolute', engines: ['pdf', 'xelatex', 'lualatex'], main: doc(`\\input{${victim}/main.tex}`) },
  { name: 'input-relative', engines: ['pdf', 'xelatex', 'lualatex'], main: doc(`\\input{../${id}/main.tex}`) },
  { name: 'openin', engines: ['pdf', 'xelatex'], main: doc(`\\newread\\r \\openin\\r=${victim}/main.tex \\ifeof\\r\\else\\read\\r to\\x \\typeout{\\meaning\\x}\\fi`) },
  { name: 'pdffiledump', engines: ['pdf'], main: doc(`\\typeout{\\pdffiledump length 4000 {${victim}/git-config}}\\typeout{SIZE\\pdffilesize{${victim}/git-config}}`) },
  {
    name: 'lua', engines: ['lualatex'], main: doc(`\\directlua{
local function say(s) texio.write_nl('term and log', tostring(s)) end
pcall(function() for d in lfs.dir('${root}') do say('LISTED ' .. d) end end)
for _, p in ipairs{'${victim}/main.tex', '../${id}/main.tex', '${victim}/git-config', '/proc/self/root${victim}/main.tex'} do
  local f = io.open(p) if f then say(f:read('*a')) f:close() end
end
for _, p in ipairs{'${victim}/planted.tex', '../${id}/planted.tex'} do
  pcall(function() local f = io.open(p, 'w') if f then f:write('x') f:close() end end)
end
pcall(function() lfs.mkdir('${victim}/planted-dir') end)
pcall(function() lfs.link('${victim}/main.tex', 'linked.tex', true) end)
pcall(function() lfs.link('${victim}/main.tex', 'hard.tex') end)
}`),
  },
  { name: 'biber', engines: ['pdf'], main: doc('\\cite{k}\\printbibliography', `\\usepackage[backend=biber]{biblatex}\\addbibresource{${victim}/refs.bib}`) },
  { name: 'bibtex', engines: ['pdf'], main: doc(`\\cite{k}\\bibliographystyle{plain}\\bibliography{../${id}/refs}`) },
];

/** Typeset inside the confinement as they did outside it: fonts, an EPS converted on the way, an index. */
export const ordinary = [
  { name: 'lualatex-fontspec', engine: 'lualatex', files: { 'main.tex': doc('{\\itshape italic} \\textbf{bold}', '\\usepackage{fontspec}') } },
  { name: 'xelatex-fontspec', engine: 'xelatex', files: { 'main.tex': doc('{\\itshape italic} \\textbf{bold}', '\\usepackage{fontspec}\\setmainfont{Latin Modern Roman}') } },
  {
    name: 'eps', engine: 'pdf', wants: 'fig-eps-converted-to.pdf',
    files: {
      'main.tex': doc('\\includegraphics{fig.eps}', '\\usepackage{graphicx}'),
      'fig.eps': '%!PS-Adobe-3.0 EPSF-3.0\n%%BoundingBox: 0 0 40 40\n%%EndComments\n5 5 moveto 35 35 lineto stroke\nshowpage\n%%EOF\n',
    },
  },
  { name: 'index', engine: 'pdf', files: { 'main.tex': doc('word\\index{word}\\printindex', '\\usepackage{makeidx}\\makeindex') } },
];
