# MCPL Viewer

A Visual Studio Code extension for viewing MCPL 3.0 particle files in a read-only table. 

Supports `.mcpl` and gzip-compressed `.mcpl.gz` files.

## Screenshot

![MCPL in Visual Studio Code](image.png)

## Features

- View particle index, PDG code, position, direction, time, energy, and weight.
- View polarisation and user flags when present in the file.
- Select cells, ranges, rows, or columns and copy them as CSV, TSV, or PSV.
- Resize columns and rows.
- Browse large particle lists with virtual scrolling.

## Usage

Open an `.mcpl` or `.mcpl.gz` file in VS Code.

## About MCPL

MCPL (Monte Carlo Particle Lists) is a binary file format for storing and exchanging particle state information.

- [MCPL project](https://github.com/mctools/mcpl)
- [MCPL paper](https://doi.org/10.1016/j.cpc.2017.04.012)

## Acknowledgements

Some table interaction and styling code is adapted from
[CSV by Jona Raphael](https://github.com/jonaraphael/csv),
licensed under the MIT License. The original copyright
notice is retained in [LICENSE](LICENSE).

The MCPL reader is implemented independently.

MCPL sample files in `example_mcpl_sources/` are distributed
under the Apache License 2.0. See
[NOTICE.md](example_mcpl_sources/NOTICE.md) and
[LICENSE.txt](example_mcpl_sources/LICENSE.txt).

## Feedback

Report bugs and request features in the [GitHub issue tracker](https://github.com/VoroninIgor2005/mcpl-vscode-viewer/issues).

## License

The extension is licensed under the [MIT License](LICENSE).

Third-party materials retain their respective licenses:

- MCPL sample files — Apache License 2.0.
- MCPL paper — CC BY 4.0.
