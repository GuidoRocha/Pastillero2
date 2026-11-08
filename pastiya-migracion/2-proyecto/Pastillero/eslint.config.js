import js from '@eslint/js';
import tseslint from 'typescript-eslint';
import prettier from 'eslint-config-prettier';

export default tseslint.config(
  {
    ignores: ['dist/**', 'node_modules/**', 'coverage/**', 'prisma/migrations/**'],
  },
  js.configs.recommended,
  ...tseslint.configs.recommendedTypeChecked,
  {
    languageOptions: {
      parserOptions: {
        projectService: true,
        tsconfigRootDir: import.meta.dirname,
      },
    },
    rules: {
      // CLAUDE.md: nunca un catch vacio; los errores se loguean con contexto.
      'no-empty': ['error', { allowEmptyCatch: false }],
      '@typescript-eslint/no-unused-vars': [
        'error',
        { argsIgnorePattern: '^_', varsIgnorePattern: '^_' },
      ],
      '@typescript-eslint/consistent-type-imports': [
        'error',
        { prefer: 'type-imports', fixStyle: 'inline-type-imports' },
      ],
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: ['**/generated/**'],
              message: 'Importa el cliente de Prisma desde src/shared/prisma.ts.',
            },
          ],
        },
      ],
    },
  },
  {
    // CLAUDE.md: sin `new Date()` sueltos en el dominio; se inyecta un Clock.
    files: ['src/modules/**/*.ts'],
    rules: {
      'no-restricted-syntax': [
        'error',
        {
          // Solo `new Date()` sin argumentos es "ahora"; `new Date(x)` es una conversion.
          selector: "NewExpression[callee.name='Date'][arguments.length=0]",
          message: 'Usa el Clock inyectado (src/shared/time.ts) en vez de new Date().',
        },
        {
          selector: "CallExpression[callee.object.name='Date'][callee.property.name='now']",
          message: 'Usa el Clock inyectado (src/shared/time.ts) en vez de Date.now().',
        },
      ],
    },
  },
  {
    // Las rutas de Fastify se declaran con plugins async aunque no siempre haya
    // un await adentro: es la forma idiomatica del framework.
    files: ['src/**/routes.ts', 'src/**/*-plugin.ts', 'src/**/inbound.ts'],
    rules: {
      '@typescript-eslint/require-await': 'off',
    },
  },
  {
    files: ['scripts/**/*.ts', 'tests/**/*.ts', '*.config.ts'],
    rules: {
      'no-console': 'off',
      // Handlers de prueba sincronicos con firma async: no vale la pena un await de relleno.
      '@typescript-eslint/require-await': 'off',
    },
  },
  {
    // Los archivos de configuracion en JS y los scripts .mjs sin dependencias
    // (scripts/whatsapp-plantillas.mjs) no estan en el proyecto de TypeScript.
    files: ['**/*.js', '**/*.mjs'],
    ...tseslint.configs.disableTypeChecked,
  },
  {
    // Scripts de Node sin dependencias: globals del runtime (sin el parser de TS, ESLint no las conoce).
    files: ['scripts/**/*.mjs'],
    languageOptions: {
      sourceType: 'module',
      globals: {
        process: 'readonly',
        console: 'readonly',
        fetch: 'readonly',
        AbortSignal: 'readonly',
      },
    },
  },
  {
    // La vista del simulador web (ADR 0026): script clasico del navegador, sin framework.
    files: ['scripts/sim-web/**/*.js'],
    languageOptions: {
      sourceType: 'script',
      globals: {
        window: 'readonly',
        document: 'readonly',
        localStorage: 'readonly',
        fetch: 'readonly',
        EventSource: 'readonly',
        performance: 'readonly',
        setTimeout: 'readonly',
        clearTimeout: 'readonly',
        setInterval: 'readonly',
        Intl: 'readonly',
        Node: 'readonly',
        navigator: 'readonly',
      },
    },
  },
  prettier,
);
