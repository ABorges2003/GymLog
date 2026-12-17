// Tests against the real Supabase project (src/**/*.e2e.test.ts), run with
// `npm run test:e2e`. Plain Node instead of the jest-expo preset, which
// replaces fetch with a stub. Only for code that does not need React Native.
module.exports = {
  testEnvironment: "node",
  testMatch: ["<rootDir>/src/**/*.e2e.test.ts"],
  transform: {
    "\\.[jt]sx?$": ["babel-jest", { presets: ["babel-preset-expo"] }],
  },
  moduleNameMapper: { "^@/(.*)$": "<rootDir>/src/$1" },
};
