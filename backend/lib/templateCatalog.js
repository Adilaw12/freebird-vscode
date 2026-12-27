// backend/lib/templateCatalog.js — names and descriptions of the paid template
// library, the server-side sibling of src/agent/promptTemplates.ts.
//
// This repository is public, so the prompt text must NOT be added here. It is
// kept in Redis: see lib/templatePrompts.js. To add a template, add its entry
// below and its text under the same id in the `templates:prompts` key.
//
// Deliberately NOT included here: an "AI-Context Generator" (.freebird/rules.md
// author) was brainstormed alongside these but flagged as a free-tier
// candidate instead — it makes every other template (paid or free) work
// better by teaching the agent the project's conventions, so it's a
// loss-leader, not something to gate. Add it to src/agent/promptTemplates.ts
// separately if/when that's picked up, not here.

export const TEMPLATE_CATALOG = [
    // ── Migration & Modernization ────────────────────────────────────────────
    {
        id: 'framework-migration-planner',
        label: 'Framework Migration Planner',
        description: 'Plan a framework/language migration (JS→TS, class→hooks, CommonJS→ESM, REST→GraphQL) with a concrete, incremental path',
        group: 'migration',
        tier: 'paid'
    },
    {
        id: 'dependency-upgrade-auditor',
        label: 'Dependency Upgrade Auditor',
        description: 'Find outdated/vulnerable dependencies and plan a safe upgrade path with real breaking-change research',
        group: 'migration',
        tier: 'paid'
    },
    {
        id: 'state-management-migrator',
        label: 'State Management Migrator',
        description: 'Migrate between state management libraries (Redux→Zustand/Context, Vuex→Pinia, etc.)',
        group: 'migration',
        tier: 'paid'
    },
    {
        id: 'callback-async-modernizer',
        label: 'Callback→Async/Await Modernizer',
        description: 'Convert legacy callback-based code to promises/async-await, preserving exact execution order and error handling',
        group: 'migration',
        tier: 'paid'
    },
    {
        id: 'css-framework-migrator',
        label: 'CSS Framework Migrator',
        description: 'Migrate between CSS approaches (Bootstrap→Tailwind, styled-components→CSS Modules, etc.)',
        group: 'migration',
        tier: 'paid'
    },

    // ── Review & Quality ──────────────────────────────────────────────────────
    {
        id: 'senior-code-reviewer',
        label: 'Senior Code Reviewer',
        description: 'Reviews a diff/PR the way a thorough senior engineer would — naming, error handling, edge cases, missed abstractions',
        group: 'review',
        tier: 'paid'
    },
    {
        id: 'db-migration-safety-checker',
        label: 'Database Migration Safety Checker',
        description: 'Reviews schema changes for locking behavior, backward compatibility, and safety under concurrent writes',
        group: 'review',
        tier: 'paid'
    },
    {
        id: 'performance-profiler',
        label: 'Performance Profiler',
        description: 'Finds N+1 queries, unnecessary re-renders, and inefficient loops, with concrete fixes',
        group: 'review',
        tier: 'paid'
    },
    {
        id: 'error-handling-auditor',
        label: 'Error Handling Auditor',
        description: 'Finds silently swallowed errors and inconsistent try/catch patterns across the codebase',
        group: 'review',
        tier: 'paid'
    },
    {
        id: 'dead-code-finder',
        label: 'Dead Code Finder',
        description: 'Locates and safely removes unused exports/files using real cross-file analysis, not just a linter\'s local view',
        group: 'review',
        tier: 'paid'
    },

    // ── Compliance & Accessibility ───────────────────────────────────────────
    {
        id: 'accessibility-auditor',
        label: 'Accessibility Auditor',
        description: 'WCAG-focused accessibility review that cites concrete violations with fixes',
        group: 'compliance',
        tier: 'paid'
    },
    {
        id: 'license-compliance-auditor',
        label: 'License Compliance Auditor',
        description: 'Flags GPL-contamination risk and license incompatibilities across dependencies',
        group: 'compliance',
        tier: 'paid'
    },
    {
        id: 'pii-data-privacy-auditor',
        label: 'PII/Data Privacy Auditor',
        description: 'Flags where personal data might be logged or stored insecurely — a compliance lens, distinct from Security Auditor\'s exploit lens',
        group: 'compliance',
        tier: 'paid'
    },
    {
        id: 'i18n-readiness-auditor',
        label: 'i18n Readiness Auditor',
        description: 'Finds hardcoded strings that should be internationalized and locale-unsafe date/number formatting',
        group: 'compliance',
        tier: 'paid'
    },

    // ── Onboarding & Docs ─────────────────────────────────────────────────────
    {
        id: 'new-codebase-onboarding-guide',
        label: 'New Codebase Onboarding Guide',
        description: 'Generates the practical "how do I get set up, where do I make my first change" doc a new hire actually needs',
        group: 'onboarding',
        tier: 'paid'
    },
    {
        id: 'api-documentation-generator',
        label: 'API Documentation Generator',
        description: 'Reads route handlers/endpoints and produces OpenAPI-style docs from what the code actually does',
        group: 'onboarding',
        tier: 'paid'
    },
    {
        id: 'changelog-generator',
        label: 'Changelog Generator',
        description: 'Reads git history since the last release and drafts a changelog matching the project\'s own established style',
        group: 'onboarding',
        tier: 'paid'
    },
    {
        id: 'pr-description-writer',
        label: 'PR Description Writer',
        description: 'Reads a diff and writes a proper summary + test plan, optionally incorporating a linked issue/ticket',
        group: 'onboarding',
        tier: 'paid'
    },

    // ── Infrastructure & DevOps ───────────────────────────────────────────────
    {
        id: 'cicd-pipeline-debugger',
        label: 'CI/CD Pipeline Debugger',
        description: 'Diagnoses failing pipeline configs by reading the actual CI YAML and recent run output',
        group: 'infra',
        tier: 'paid'
    },
    {
        id: 'dockerfile-optimizer',
        label: 'Dockerfile Optimizer',
        description: 'Reviews Dockerfiles for image bloat, running-as-root, and missed multi-stage build opportunities',
        group: 'infra',
        tier: 'paid'
    },
    {
        id: 'iac-reviewer',
        label: 'Infrastructure-as-Code Reviewer',
        description: 'Checks Terraform/CloudFormation/Pulumi configs for common misconfigurations (open security groups, unencrypted storage)',
        group: 'infra',
        tier: 'paid'
    },

    // ── Security ─────────────────────────────────────────────────────────────
    {
        id: 'pentest-readiness-planner',
        label: 'Pentest Readiness Planner',
        description: 'Maps your app\'s attack surface, builds an OWASP-aligned pentest plan, and checks the riskiest areas against your own local or staging build before an external test',
        group: 'security',
        tier: 'paid'
    },

    // ── Team & Process ────────────────────────────────────────────────────────
    {
        id: 'code-ownership-mapper',
        label: 'Code Ownership Mapper',
        description: 'Uses git history to show who has real context on which parts of the codebase, useful for review routing',
        group: 'team',
        tier: 'paid'
    },
    {
        id: 'technical-debt-prioritizer',
        label: 'Technical Debt Prioritizer',
        description: 'A focused, prioritized backlog of technical debt with rough effort/impact per item',
        group: 'team',
        tier: 'paid'
    },
    {
        id: 'env-variable-auditor',
        label: 'Environment Variable Auditor',
        description: 'Finds env vars referenced in code but missing from .env.example, or vice versa',
        group: 'team',
        tier: 'paid'
    },

    // ── Framework & Language Specialists ─────────────────────────────────────
    {
        id: 'react-component-auditor',
        label: 'React Component Auditor',
        description: 'Hooks misuse, missing dependency arrays, unnecessary re-renders, prop drilling',
        group: 'specialists',
        tier: 'paid'
    },
    {
        id: 'sql-query-optimizer',
        label: 'SQL Query Optimizer',
        description: 'Raw SQL/ORM queries checked for missing indexes, N+1 patterns, and inefficient joins',
        group: 'specialists',
        tier: 'paid'
    },
    {
        id: 'python-type-hint-adder',
        label: 'Python Type Hint Adder',
        description: 'Adds/improves type hints across an untyped codebase, matching mypy/pyright conventions',
        group: 'specialists',
        tier: 'paid'
    },
    {
        id: 'graphql-schema-reviewer',
        label: 'GraphQL Schema Reviewer',
        description: 'N+1 resolver patterns, missing pagination, and breaking changes vs. a previous schema version',
        group: 'specialists',
        tier: 'paid'
    },

    // ── Release & Ops ─────────────────────────────────────────────────────────
    {
        id: 'changelog-aware-release-assistant',
        label: 'Changelog-Aware Release Assistant',
        description: 'Bumps version strings consistently across a project/monorepo and drafts release notes matching established style',
        group: 'release',
        tier: 'paid'
    },
    {
        id: 'feature-flag-cleanup',
        label: 'Feature Flag Cleanup',
        description: 'Finds stale/permanently-on flags and removes the dead branches around them',
        group: 'release',
        tier: 'paid'
    },
    {
        id: 'breaking-change-detector',
        label: 'Breaking Change Detector',
        description: 'Diffs the current branch against main/a previous tag, flags changes to exported functions/public APIs',
        group: 'release',
        tier: 'paid'
    },

    // ── Testing Deep-Dives (companions to the free Multi-File Test Engineer) ──
    {
        id: 'flaky-test-diagnostician',
        label: 'Flaky Test Diagnostician',
        description: 'Investigates one specific failing/flaky test and either fixes it or explains the real root cause',
        group: 'testing',
        tier: 'paid'
    },
    {
        id: 'test-coverage-gap-report',
        label: 'Test Coverage Gap Report',
        description: 'Runs the project\'s own coverage tool, then prioritizes which uncovered lines actually matter',
        group: 'testing',
        tier: 'paid'
    },

    // ── Data Analysis ────────────────────────────────────────────────────────
    {
        id: 'exploratory-data-analysis',
        label: 'Exploratory Data Analysis',
        description: 'Profiles a dataset for data-quality issues, distributions, and correlations that actually matter before you build on it',
        group: 'data-analysis',
        tier: 'paid'
    }
];
