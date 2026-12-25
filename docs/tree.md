# college-scorecard-mcp-server - Directory Structure

Generated on: 2026-12-25 09:25:27

```text
college-scorecard-mcp-server/
├── .claude-plugin/
│   └── plugin.json
├── .codex-plugin/
│   ├── mcp.json
│   └── plugin.json
├── .github/
│   ├── ISSUE_TEMPLATE/
│   │   ├── bug_report.yml
│   │   ├── config.yml
│   │   └── feature_request.yml
│   ├── workflows/
│   │   └── codeql.yml
│   ├── CODE_OF_CONDUCT.md
│   ├── CONTRIBUTING.md
│   ├── FUNDING.yml
│   └── SECURITY.md
├── .vscode/
│   ├── extensions.json
│   └── settings.json
├── changelog/
│   ├── 0.1.x/
│   ├── 0.2.x/
│   ├── 0.3.x/
│   ├── 0.4.x/
│   ├── 0.5.x/
│   ├── 0.6.x/
│   └── template.md
├── docs/
│   ├── design.md
│   └── idea.md
├── framework-skills/
│   ├── add-app-tool/
│   │   └── SKILL.md
│   ├── add-prompt/
│   │   └── SKILL.md
│   ├── add-resource/
│   │   └── SKILL.md
│   ├── add-service/
│   │   └── SKILL.md
│   ├── add-skill/
│   │   └── SKILL.md
│   ├── add-test/
│   │   └── SKILL.md
│   ├── add-tool/
│   │   └── SKILL.md
│   ├── api-auth/
│   │   └── SKILL.md
│   ├── api-canvas/
│   │   └── SKILL.md
│   ├── api-config/
│   │   └── SKILL.md
│   ├── api-context/
│   │   └── SKILL.md
│   ├── api-errors/
│   │   └── SKILL.md
│   ├── api-linter/
│   │   └── SKILL.md
│   ├── api-mirror/
│   │   └── SKILL.md
│   ├── api-services/
│   │   ├── references/
│   │   │   ├── graph.md
│   │   │   ├── llm.md
│   │   │   └── speech.md
│   │   └── SKILL.md
│   ├── api-telemetry/
│   │   └── SKILL.md
│   ├── api-testing/
│   │   └── SKILL.md
│   ├── api-utils/
│   │   ├── references/
│   │   │   ├── formatting.md
│   │   │   ├── parsing.md
│   │   │   └── security.md
│   │   └── SKILL.md
│   ├── api-workers/
│   │   └── SKILL.md
│   ├── code-simplifier/
│   │   └── SKILL.md
│   ├── design-mcp-server/
│   │   └── SKILL.md
│   ├── field-test/
│   │   └── SKILL.md
│   ├── git-wrapup/
│   │   └── SKILL.md
│   ├── maintenance/
│   │   └── SKILL.md
│   ├── orchestrations/
│   │   ├── workflows/
│   │   │   ├── field-test-fix.md
│   │   │   ├── fix-wrapup-release.md
│   │   │   ├── greenfield-build.md
│   │   │   └── maintenance-release.md
│   │   └── SKILL.md
│   ├── polish-docs-meta/
│   │   ├── references/
│   │   │   ├── agent-protocol.md
│   │   │   ├── package-meta.md
│   │   │   ├── readme.md
│   │   │   └── server-json.md
│   │   └── SKILL.md
│   ├── release-and-publish/
│   │   └── SKILL.md
│   ├── release-pr-review/
│   │   └── SKILL.md
│   ├── report-issue-framework/
│   │   └── SKILL.md
│   ├── report-issue-local/
│   │   └── SKILL.md
│   ├── security-pass/
│   │   └── SKILL.md
│   ├── setup/
│   │   └── SKILL.md
│   ├── techniques/
│   │   ├── references/
│   │   │   └── outline-on-overflow.md
│   │   └── SKILL.md
│   └── tool-defs-analysis/
│       └── SKILL.md
├── scripts/
│   ├── build-changelog.ts
│   ├── build.ts
│   ├── check-dependency-specifiers.ts
│   ├── check-docs-sync.ts
│   ├── check-earnings-provenance.ts
│   ├── check-framework-antipatterns.ts
│   ├── check-skill-versions.ts
│   ├── check-skills-sync.ts
│   ├── clean-mcpb.ts
│   ├── clean.ts
│   ├── devcheck.ts
│   ├── install-otel.ts
│   ├── lint-mcp.ts
│   ├── lint-packaging.ts
│   ├── list-skills.ts
│   ├── prune-musl-packages.ts
│   ├── release-github.ts
│   └── tree.ts
├── skills/
│   └── college-scorecard-guide/
│       └── SKILL.md
├── src/
│   ├── config/
│   │   └── server-config.ts
│   ├── data/
│   │   ├── cip-2020.json
│   │   ├── cip-codes.ts
│   │   ├── earnings-context.ts
│   │   ├── field-catalog.ts
│   │   ├── program-provenance.ts
│   │   └── repayment-context.ts
│   ├── mcp-server/
│   │   ├── prompts/
│   │   │   └── definitions/
│   │   │       └── compare.prompt.ts
│   │   ├── resources/
│   │   │   └── definitions/
│   │   │       ├── example-schools.ts
│   │   │       ├── programs-page.resource.ts
│   │   │       ├── programs.resource.ts
│   │   │       └── school.resource.ts
│   │   ├── tools/
│   │   │   └── definitions/
│   │   │       ├── compare-schools.tool.ts
│   │   │       ├── get-earnings.tool.ts
│   │   │       ├── get-programs.tool.ts
│   │   │       ├── get-school.tool.ts
│   │   │       ├── list-fields.tool.ts
│   │   │       ├── lookup-cip.tool.ts
│   │   │       ├── search-programs.tool.ts
│   │   │       ├── search-schools.tool.ts
│   │   │       └── value-analysis.tool.ts
│   │   ├── format-helpers.ts
│   │   ├── institution-context.ts
│   │   ├── program-format.ts
│   │   └── repayment.ts
│   ├── services/
│   │   └── scorecard/
│   │       ├── input-normalization.ts
│   │       ├── metric-availability.ts
│   │       ├── program-outcomes.ts
│   │       ├── scorecard-service.ts
│   │       └── types.ts
│   └── index.ts
├── tests/
│   ├── fixtures/
│   │   ├── cip-2020.json
│   │   ├── earnings-reference.json
│   │   └── program-provenance.json
│   ├── prompts/
│   │   └── compare.prompt.test.ts
│   ├── resources/
│   │   ├── programs.resource.test.ts
│   │   └── school.resource.test.ts
│   ├── scripts/
│   │   ├── bundle-runtime.test.ts
│   │   └── check-earnings-provenance.test.ts
│   ├── services/
│   │   ├── program-outcomes.test.ts
│   │   ├── repayment-contract.test.ts
│   │   ├── scorecard-contract.test.ts
│   │   ├── scorecard-service.test.ts
│   │   └── value-analysis-contract.test.ts
│   └── tools/
│       ├── compare-schools.tool.test.ts
│       ├── comparison-ranking.test.ts
│       ├── get-earnings.tool.test.ts
│       ├── get-programs.tool.test.ts
│       ├── get-school.tool.test.ts
│       ├── institution-updates.test.ts
│       ├── list-fields.tool.test.ts
│       ├── lookup-cip.tool.test.ts
│       ├── program-format.test.ts
│       ├── program-pages.test.ts
│       ├── search-programs.tool.test.ts
│       ├── search-schools.tool.test.ts
│       └── value-analysis.tool.test.ts
├── .dockerignore
├── .env.example
├── .gitattributes
├── .gitignore
├── .mcpbignore
├── AGENTS.md
├── biome.json
├── bun.lock
├── bunfig.toml
├── CHANGELOG.md
├── CITATION.cff
├── CLAUDE.md
├── devcheck.config.json
├── Dockerfile
├── LICENSE
├── manifest.json
├── mcp.json
├── package.json
├── plugin.json
├── README.md
├── server.json
├── tsconfig.build.json
├── tsconfig.json
├── tsconfig.scripts.json
└── vitest.config.ts
```

_Note: This tree excludes files and directories matched by .gitignore and default patterns._
