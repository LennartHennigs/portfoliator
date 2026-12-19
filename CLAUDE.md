# Portfoliator

- `node tools/run-tests.mjs [filter]` - all suites, or those matching the filter. Suites skip without `rom/` files or `cards/*.img` (both gitignored); a suite that crashes on a missing file is a bug.
- i18n: Polish text is the source and the key. Every new user-facing string needs an entry in `js/ui/dict-en.js`; check with `node tools/i18n-check.mjs`. Tests and code comments are in Polish, the READMEs and tools/mcp are in English.
- Docs come in pairs: `README.md` / `README-PL.MD`, `CHANGELOG.md` / `CHANGELOG-PL.MD`. Change both. Unreleased work goes under "Unreleased"; commit hashes in headings are added one entry late.
- `tools/mcp/`: run `npm install` there first. After changing `server.mjs`, check it by driving it with the SDK client (`@modelcontextprotocol/sdk` client + stdio transport), not just `node --check`. Bad tool arguments come back as thrown MCP errors; tool failures as `isError` results.
- `js/ui/fat12.js` reads card images that may be damaged or hand-made: clamp sizes read from the image, and add the case to `tools/tests/card-dirs.mjs`.
