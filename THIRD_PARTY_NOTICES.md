# Third-party notices

CandleCraft's own source code remains under the MIT License (see [LICENSE](LICENSE)). This file records the
third-party components whose terms add obligations to a build that includes them; it does not change the licence of
CandleCraft's own code.

## PineWASM

| | |
|---|---|
| Component | PineWASM (`@aiedge/pinewasm`) |
| Version | 26.1.0 |
| Pinned revision | `eb388bd10dd96015f2109b7127d8a2999a482c3c` |
| Upstream | https://github.com/artificial-intelligence-edge/PineWASM |
| Licence | AGPL-3.0-only |
| Used by | the `candlecraft-pine` crate (`src-tauri/crates/pine`), called by `candlecraft_core::pine` and the desktop and web command seam |

CandleCraft does not modify PineWASM. It depends on the upstream revision named above through the
`pinewasm_compiler` crate declared in `src-tauri/crates/pine/Cargo.toml`; that crate is itself marked
`license = "AGPL-3.0-only"` because it links PineWASM.

### Source and distribution obligations

PineWASM is licensed under the GNU Affero General Public License, version 3 only (AGPL-3.0-only). CandleCraft's own
code stays under its existing MIT License, but a build that combines CandleCraft with PineWASM is a distribution of
PineWASM and carries the AGPL-3.0-only obligations for it. Distributing such a build is not the same as running
CandleCraft locally, and it is the distributor's responsibility to meet those obligations, including:

- passing on the licence and copyright notices for PineWASM;
- making the complete corresponding source of the PineWASM revision in the build available to recipients;
- keeping the source offer valid for the build being distributed; and
- granting recipients the AGPL rights to the covered work, including any modifications.

Offering the app only as a network service has its own obligations under section 13 of the AGPL; that is distinct
from shipping binaries.

### How to obtain the source

The corresponding source of the pinned revision is the upstream repository at that commit:

```bash
git clone https://github.com/artificial-intelligence-edge/PineWASM.git
cd PineWASM
git checkout eb388bd10dd96015f2109b7127d8a2999a482c3c
```

The same tree is available as an archive:

https://github.com/artificial-intelligence-edge/PineWASM/archive/eb388bd10dd96015f2109b7127d8a2999a482c3c.tar.gz

CandleCraft's own source for a released build is at
https://github.com/mahfujchowdhury/TradingView-Rust at the release tag of that build. Together, the CandleCraft
source at the tag and the PineWASM tree at the revision above are the corresponding source for a distributed build.
Anyone redistributing a build should carry this notice and those source locations with it.

## Other components

Chart rendering uses [FerroChart](https://ferrochart.com/), licensed under the Apache License 2.0. Other
dependencies carry the licences declared in `package.json`, `src-tauri/Cargo.toml` and `Cargo.lock`. Built-in
indicators remain in the JavaScript `lightweight-charts-indicators` library and are not part of the PineWASM work.

## Not legal advice

This notice is informational, not legal advice. It summarizes the licences recorded in the repository and points to
the upstream source; it is not a legal opinion on how the AGPL applies to a particular build, service or
distribution. Consult a qualified professional for legal advice about your distribution.
