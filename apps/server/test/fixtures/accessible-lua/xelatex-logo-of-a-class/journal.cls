\LoadClass{article}
\RequirePackage{graphicx}
\newsavebox\logo
\AtBeginDocument{\sbox\logo{\includegraphics[height=1cm]{logo.eps}}}
\let\oldmaketitle\maketitle
\def\maketitle{\noindent\usebox\logo\oldmaketitle}
