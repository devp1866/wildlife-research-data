import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',
    globals: true,
    include: ['src/**/*.test.ts'],
    env: {
      SUPABASE_URL: 'https://placeholder.supabase.co',
      SUPABASE_SERVICE_ROLE_KEY: 'placeholder-service-role-key',
    },
    coverage: {
      provider: 'v8',
      include: [
        'src/services/location-privacy.service.ts',
        'src/services/permission.service.ts',
        'src/utils/security.ts',
        'src/utils/exif.ts',
        'src/services/media-sanitizer.service.ts',
        'src/services/audit.service.ts',
      ],
      thresholds: {
        statements: 70,
        branches: 70,
        functions: 70,
        lines: 70,
      },
    },
  },
});
