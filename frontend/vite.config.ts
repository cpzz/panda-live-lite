import {dirname, resolve} from 'node:path'
import {fileURLToPath} from 'node:url'
import {defineConfig} from 'vite'
import react from '@vitejs/plugin-react'

const rootDir = dirname(fileURLToPath(import.meta.url))

// https://vitejs.dev/config/
export default defineConfig({
  plugins: [react()],
  build: {
    outDir: "../backend/frontend/dist",
    emptyOutDir: true,
    rollupOptions: {
      input: {
        main: resolve(rootDir, "index.html"),
        // Diagram sandbox as a separate page; Wails asset server serves it
        // as a same-origin iframe at http://wails.localhost/src/render-sandbox/sandbox.html.
        sandbox: resolve(rootDir, "src/render-sandbox/sandbox.html"),
      },
    },
  },
})
