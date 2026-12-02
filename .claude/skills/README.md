# Workspace Skills

This workspace includes four repo-scoped Claude Code skills (paired with the subagents in `.claude/agents/`) designed for the Automated Expense Tracker project.

Available skills:

- `react-native-engineer` for Expo/React Native frontend work, screenshot-to-UI implementation, and analytics visuals.
- `backend-engineer` for Node.js, Express, PostgreSQL, SQL, auth, and API work in `Backend/`.
- `ai-engineer` for SMS or phone-message extraction, structured AI outputs, DB persistence, and model integration.
- `product-manager` for planning, delivery coordination, acceptance criteria, prioritization, and release management.

Design principles:

- Every skill is grounded in this repo's current package manifests and folder structure.
- Each skill prefers existing dependencies before proposing new libraries.
- Each skill encodes practical coding standards rather than generic role descriptions.

Suggested usage:

- Use the frontend skill when implementing or redesigning screens from screenshots or mockups.
- Use the backend skill when touching API contracts, SQL, auth, or persistence.
- Use the AI skill when converting messages into expense records or integrating model output with Postgres.
- Use the product skill when defining scope, sequencing work, or coordinating across frontend, backend, and AI.
