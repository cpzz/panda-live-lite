import {cpSync, existsSync, readFileSync} from 'node:fs'
import {dirname, resolve} from 'node:path'
import {fileURLToPath} from 'node:url'
import {defineConfig, type Plugin} from 'vite'
import react from '@vitejs/plugin-react'

const rootDir = dirname(fileURLToPath(import.meta.url))

/** Serve and bundle PDF.js CMap data so CID fonts render without network access. */
function pdfjsCmaps(): Plugin {
  const source = resolve(rootDir, "node_modules/pdfjs-dist/cmaps")
  const prefix = "/pdfjs/cmaps/"
  return {
    name: "panda-pdfjs-cmaps",
    configureServer(server) {
      server.middlewares.use((request, response, next) => {
        const url = request.url ?? ""
        if (!url.startsWith(prefix)) {
          next()
          return
        }
        const name = decodeURIComponent(url.slice(prefix.length).split("?")[0])
        const file = resolve(source, name)
        if (!file.startsWith(source) || !existsSync(file)) {
          response.statusCode = 404
          response.end()
          return
        }
        response.setHeader("Content-Type", "application/octet-stream")
        response.end(readFileSync(file))
      })
    },
    writeBundle() {
      if (existsSync(source)) {
        cpSync(source, resolve(rootDir, "../backend/frontend/dist/pdfjs/cmaps"), {recursive: true})
      }
    },
  }
}

// https://vitejs.dev/config/
export default defineConfig({
  plugins: [react(), pdfjsCmaps()],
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
