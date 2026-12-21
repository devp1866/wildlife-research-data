import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',
    globals: true,
    include: ['src/**/*.test.ts'],
    coverage: {
      provider: 'v8',
      include: [
        'src/services/location-privacy.service.ts',
        'src/services/permission.service.ts',
        'src/utils/security.ts',
        'src/utils/exif.ts',
      ],
    },
  },
});
