\NeedsTeXFormat{LaTeX2e}
\ProvidesClass{mill}
\LoadClass{article}
\RequirePackage{graphicx}
\RequirePackage[hidelinks]{hyperref}
\newcommand{\proofof}[1]{\href{https://mill.example/proofs/#1}{\includegraphics[height=8pt]{example-image-a}}}
\newcommand{\miller}[2]{\href{https://millers.example/#2}{#1 \includegraphics[height=8pt]{example-image-b}}}
\newcommand{\ornament}{\includegraphics[height=8pt]{example-image-c}}
