/**
 * Flat ESLint config for Heeler. The shared ruleset and toolchain come from `@rancher/shell`.
 * Tests run on `node --test`, so they only need node's globals.
 */
import globals from 'globals';
import shellConfig from '@rancher/shell/eslint.config.base.mjs';

export default [
  ...shellConfig,
  {
    files:           ['pkg/heeler/tests/**/*.mjs'],
    languageOptions: { globals: { ...globals.node } },
  },
];
