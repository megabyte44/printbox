## What and why

<!-- Short description. Link the issue this closes. -->

## Checklist

- [ ] Discussed in an issue first
- [ ] Web: `npm run lint`, `npx tsc --noEmit`, `npm test` pass (if `web/` changed)
- [ ] Shop app: `cargo fmt --check`, `cargo clippy --all-targets -- -D warnings`, `cargo test` pass (if `merchant/` changed)
- [ ] `docs/SPEC.md` updated if the contract changed
- [ ] No secrets or `.env` files committed
