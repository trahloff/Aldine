\ProvidesClass{orchard}
\LoadClass{article}
\def\switcht@albion{\def\ackname{Acknowledgments.}\def\discintname{Disclosure of Interests.}}
\def\switcht@deutsch{\def\ackname{Danksagung.}\def\discintname{Offenlegung von Interessen.}}
\switcht@albion
\newenvironment{credits}{\begingroup\small
\renewcommand\subsubsection{\@startsection{subsubsection}{3}{\z@}{-12pt}{-0.5em}{\normalfont\small}}}{\endgroup}
