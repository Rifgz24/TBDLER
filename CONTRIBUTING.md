# Contributing to TBDLER

Contributions that fix bugs, improve TeraBox compatibility, or add focused tests are welcome.

## Development Workflow

1. Fork the repository and create a branch from `main`.
2. Install dependencies with `npm install` and configure `.env.local` from `.env.example`.
3. Keep changes scoped to the issue being solved and avoid adding heavy dependencies when standard Web or Node APIs are sufficient.
4. Add or update unit tests in `tests/` for parser, security, or resolver changes.
5. Run all checks before opening a pull request:

```bash
npm run typecheck
npm run lint
npm run test
npm run build
```

## Pull Request Guidelines

- Use clear commit messages (`feat:`, `fix:`, `perf:`, `docs:`, `test:`).
- Never commit `.env`, `.env.local`, or real `ndus` cookies.
- Verify Light and Dark themes plus mobile layouts (`360px` to desktop) for any UI changes.
