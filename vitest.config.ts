import { defineConfig } from 'vitest/config'
import unyaml from '@cordisjs/unyaml/vite'

export default defineConfig({
    esbuild: { jsx: 'automatic' },
    // The form client imports the host's locale .yml files.
    plugins: [unyaml()],
    test: {
        include: ['tests/**/*.test.{ts,tsx}'],
        testTimeout: 15000
    }
})
