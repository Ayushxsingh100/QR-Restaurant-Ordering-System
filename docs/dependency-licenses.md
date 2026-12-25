# Dependency license inventory

[Machine-readable inventory](dependency-licenses.json) records installed direct and transitive packages, resolved versions and package-declared licenses. It omits local paths and platform binaries that were not installed. The pnpm lockfile also resolves optional packages for other platforms. Generate a corresponding inventory on the release platform and review its binary and browser distribution terms before redistribution.

Run `pnpm licenses:inventory` after a frozen installation. Review the reported licenses and upstream license/notice files, preserve attribution where required, and review manual additions such as theme assets separately. Source code for DineFlow QR remains founder-controlled. Third-party dependency licenses govern their respective packages.
