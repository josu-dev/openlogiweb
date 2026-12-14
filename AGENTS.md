# AGENTS.md

## Git

- Follow [Conventional Commits](https://www.conventionalcommits.org/) for all commit messages: `<type>[optional scope]: <description>`.
- Use standard types: `feat`, `fix`, `docs`, `style`, `refactor`, `perf`, `test`, `build`, `ci`, `chore`.
- Keep the subject concise, imperative, and lowercase without a trailing period.
- Bump `version` in `package.json` following [Semantic Versioning](https://semver.org/) when a change warrants a new version (e.g., user-facing features, bug fixes, or breaking changes — increment the prerelease counter such as `0.1.0-alpha.N` while in prerelease, or patch/minor/major once stable). Skip version bumps for docs-only updates, tooling/chore changes, or internal refactors with no user-facing impact.
