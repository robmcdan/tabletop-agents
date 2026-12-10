# Attribution

**This work includes material from the System Reference Document 5.2.1 ("SRD 5.2.1") by Wizards of the Coast LLC, available at https://www.dndbeyond.com/srd. The SRD 5.2.1 is licensed under the Creative Commons Attribution 4.0 International License, available at https://creativecommons.org/licenses/by/4.0/legalcode.**

This project is 5E compatible.

## Data sources

* `data/srd/2024/*.json` is derived from the
  [5e-bits/5e-srd-api](https://github.com/5e-bits/5e-srd-api) project
  (`packages/5e-database/src/2024/en`), pinned at commit
  `ef9cf6bd5b07dfe92691ea8ee32e1aa07f26e4ef` (release `5e-database-v7.10.2`).
  That project is licensed under the MIT License,
  Copyright (c) 2018-2020 Adrian Padua, Christopher Ward.
  See `data/srd/2024/MANIFEST.json` for the exact files, URLs, and sizes;
  `scripts/fetch-srd.ts` reproduces the download.
* `data/srd/2024/rules/*.md` and `rules/index.json` are extracted from the
  SRD 5.2.1 text by `scripts/extract-rules.ts`. Only PDF artifacts (page
  headers, line wrapping, hyphenation) were cleaned; the rules text is
  otherwise unchanged.
