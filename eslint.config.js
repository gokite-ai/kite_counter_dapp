/**
 * ESLint flat configuration for the Kite Counter dApp.
 *
 * This config targets the browser-based React frontend written in JavaScript
 * and JSX. It is consumed by ESLint's flat config loader (ESLint 9+), which
 * expects a default-exported array of config objects applied in order.
 *
 * Sections:
 *   1. Global ignores (build output).
 *   2. Language options, plugins, and rules for `**/*.{js,jsx}` files.
 *
 * @module eslint.config
 * @see https://eslint.org/docs/latest/use/configure/configuration-files
 */
import js from "@eslint/js";
import globals from "globals";
import react from "eslint-plugin-react";
import reactHooks from "eslint-plugin-react-hooks";
import reactRefresh from "eslint-plugin-react-refresh";

export default [
  // Skip generated build artifacts so they are never linted.
  { ignores: ["dist"] },
  {
    // Apply the following settings only to JavaScript and JSX source files.
    files: ["**/*.{js,jsx}"],
    languageOptions: {
      ecmaVersion: 2020,
      // Provide browser globals (window, document, etc.) since this is a web dApp.
      globals: globals.browser,
      parserOptions: {
        ecmaVersion: "latest",
        // Enable JSX parsing for React components.
        ecmaFeatures: { jsx: true },
        sourceType: "module",
      },
    },
    // Pin the React version so eslint-plugin-react does not auto-detect it.
    settings: { react: { version: "18.3" } },
    plugins: {
      react,
      "react-hooks": reactHooks,
      "react-refresh": reactRefresh,
    },
    rules: {
      // Start from the recommended rule sets, then apply targeted overrides below.
      ...js.configs.recommended.rules,
      ...react.configs.recommended.rules,
      ...react.configs["jsx-runtime"].rules,
      ...reactHooks.configs.recommended.rules,
      // Allow target="_blank" links without requiring rel="noreferrer".
      "react/jsx-no-target-blank": "off",
      // Warn when a module exports both components and non-components, which
      // breaks React Fast Refresh; constant exports are safe and allowed.
      "react-refresh/only-export-components": [
        "warn",
        { allowConstantExport: true },
      ],
    },
  },
];
