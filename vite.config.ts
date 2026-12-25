import { loadEnv } from 'vite'
import { defineConfig } from 'vitest/config'
import react from '@vitejs/plugin-react'
import tailwind from '@tailwindcss/vite'

export default defineConfig(({ mode }) => {
  const { VITE_CLERK_PUBLISHABLE_KEY, NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY, APP_ORIGIN } = loadEnv(mode, process.cwd(), '')
  return {
    plugins: [react(), tailwind()],
    define: {
      'import.meta.env.VITE_RELAY_WORKSPACE_ORIGIN': JSON.stringify(APP_ORIGIN ? new URL(APP_ORIGIN).origin : ''),
      'import.meta.env.VITE_CLERK_PUBLISHABLE_KEY': JSON.stringify(VITE_CLERK_PUBLISHABLE_KEY || NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY || ''),
    },
    test: { include: ['tests/**/*.test.{ts,tsx}'], environment: 'jsdom' },
  }
})
