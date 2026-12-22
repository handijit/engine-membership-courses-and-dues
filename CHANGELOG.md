# Changelog

All notable changes to this package are documented here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the package follows
[Semantic Versioning](https://semver.org/). Nothing is published before 1.0.0.

## [Unreleased]

### Added

- The engine's frame: its entries, the settings table, the shared operations (settings, first
  start, search, transfer, sample, reports, outputs), the program shell and the host.
- The cards and accounts of domain-party; a merge of two cards moves every row that names the one
  that goes, and a test proves it over the file's own tables (`auditPartyMerge`).
- People with their roles, guardians and siblings; family and flat accounts with the debt brought from before;
  staff, services, discounts, late rules; units with their owners and tenants over time; groups, levels and
  periods; papers, letters and message texts; import, export and reports of these.
- The kind of business chosen at the first start (`setup`), its words, menu and ready lists.
- The rules of price, payment plan, distribution, lateness, rights, freezing, refund, clash and gate as pure
  functions of the main entry.
- "Geri al" in the done message (`core.undo`); a closed period's groups change by no way.
- Requires @handijitcom/engine-kit ^2.6.0, @handijitcom/app-kit ^7.8.0 and @handijitcom/data ^2.11.1.
