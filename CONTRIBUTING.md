# Contributing

Thanks for your interest. Please open an issue first to discuss any change, so we do not duplicate or waste effort.

## Checks

Run the same checks as CI before opening a pull request.

Web (`web/`):

```bash
npm ci
npm run lint
npx tsc --noEmit
npm test
```

Shop app (`merchant/`):

```bash
cargo fmt --check
cargo clippy --all-targets -- -D warnings
cargo test
```

Maintainers: the publish and release workflow is in [docs/releasing.md](docs/releasing.md).

## Rules

- Keep changes small and focused. Update [docs/SPEC.md](docs/SPEC.md) first if you change the web/app contract.
- Contributions are accepted under the project license, [PolyForm Noncommercial 1.0.0](LICENSE).
- Never commit secrets, `.env` files, API keys or private keys.
- To report a security problem, see [SECURITY.md](SECURITY.md) instead of opening an issue.
