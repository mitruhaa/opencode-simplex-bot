import tsPlugin from "@typescript-eslint/eslint-plugin";
import prettierConfig from "eslint-config-prettier/flat";

export default [
  ...tsPlugin.configs["flat/recommended"],
  prettierConfig,
  {
    files: ["**/*.ts"],
    languageOptions: {
      ecmaVersion: 2022,
      sourceType: "module",
    },
    rules: {
      "@typescript-eslint/explicit-function-return-type": "off",
      "@typescript-eslint/no-explicit-any": "warn",
      "@typescript-eslint/no-unused-vars": ["warn", { argsIgnorePattern: "^_" }],
      "no-console": "error",
    },
  },
  {
    files: ["src/utils/logger.ts"],
    rules: {
      "no-console": "off",
    },
  },
  {
    // grammY is gone; the native SimpleX library is loaded only by src/simplex/client.ts,
    // so no other module can pull the native addon in by accident.
    files: ["src/**/*.ts"],
    ignores: ["src/simplex/client.ts"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            { group: ["grammy", "grammy/*", "@grammyjs/*"], message: "Telegram support was removed." },
            {
              group: ["simplex-chat", "simplex-chat/*"],
              allowTypeImports: true,
              message: "Load the SimpleX core only through src/simplex/client.ts.",
            },
          ],
        },
      ],
    },
  },
];
