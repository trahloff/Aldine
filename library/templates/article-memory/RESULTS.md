# Results

Where each figure, table and number in the paper comes from: the script or
command that makes it, its inputs, and the file it writes. Raw data stays
outside this project; name where it lives and its checksum
(`shasum -a 256 <file>`), so anyone can check they have the same data.

Every `\includegraphics` file needs a row here. Numbers in the text go
through `\result{key}`: your script writes `results/values.tex`, one
`\resultdef{key}{value}` line each (see `aldine-results.sty`). Output
SHA-256 is optional: the checksum of the output file when you made it, so
the editor can tell when the file no longer matches.

| Output | Output SHA-256 | Made by | Inputs | Raw data (location, SHA-256) |
|---|---|---|---|---|
