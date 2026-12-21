import js from "@eslint/js";
import ts from "typescript-eslint";
export default [
  { ignores: ["**/dist/**", ".local/**", ".npm-cache/**", "**/*.cjs"] },
  js.configs.recommended,
  ...ts.configs.recommended,
];
