# React Native Repo Context

Use this file as the repo-specific grounding for frontend work.

Current stack detected from `Frontend/package.json`:

- Expo `~54.0.33`
- React Native `0.81.5`
- React `19.1.0`
- TypeScript `~5.9.2`
- React Navigation `@react-navigation/native` `^7.1.28`
- Bottom tabs and native stack navigation
- React Native Paper `^5.15.0`
- Reanimated `~4.1.1`
- AsyncStorage `^2.2.0`
- Zustand `^4.4.0`
- `react-native-svg` `^13.12.0`, used for the hand-built charts
- `react-native-chart-kit` `^6.12.0`, installed but not imported anywhere
- `dayjs` for dates
- `expo-image`, `expo-secure-store`, `expo-splash-screen`, `expo-system-ui`
- `expo-router` is installed but **not used**. The app boots from `index.js` → `src/app/App.tsx` with React Navigation.

Observed repo patterns:

- Screens live under `src/screens/<name>/`, with screen-only parts in `components/` (e.g. `home/components/`, `analytics/components/`). The `transcations/` folder name is misspelled; keep it.
- Navigation: `src/app/navigation/RootNavigator.tsx` (native stack, auth vs. app screens via `AuthContext`) and `TabNavigator.tsx` (bottom tabs).
- API calls live in `src/services/` (`authApi.ts`, `expenseAPI.ts`). The base URL comes from `src/config/api.ts`.
- State: Zustand slices in `src/store/slices/`, read through the hooks in `src/store/useStore.ts` (`useExpenses`, `useGetUser`, ...).
- Theme colors and shadows are defined in `src/theme/GlobalTheme.ts` (`lightTheme`, `shadows`). Shared surfaces: `src/styleComponents/` (`CustomCard`, `PillSegment`).
- Imports use the `@/src/...` alias for cross-folder imports and relative paths within a feature folder.
- Charts are custom SVG components: `analytics/components/SpendingBreakdownChart.tsx` (donut built from `Path`/`Circle`) and `home/components/WeeklyTrendChart.tsx` (line chart with gradient fill).
- `AddExpense.tsx` uses responsive sizing with `useWindowDimensions`, form validation in the component, and syncs with the server after writes.
- There is no SMS input or review screen yet.

Practical implications:

- Build new charts with `react-native-svg`, following the existing chart components. Don't add another chart library; prefer removing the unused `react-native-chart-kit` to building on it.
- Do not assume Tailwind, NativeWind, or styled-components are available.
- Prefer Paper theme colors and existing screen composition patterns.
- Keep TypeScript types explicit when introducing shared UI data models.
