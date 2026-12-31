import path from "path"
import tailwindcss from "@tailwindcss/vite"
import react from "@vitejs/plugin-react"
import { defineConfig, type Plugin } from "vite"
import { ViteImageOptimizer } from "vite-plugin-image-optimizer"

/**
 * The website and the QR code form are separate downloads (see main.tsx). This puts a small script in index.html that
 * asks for the right one straight away instead of after the main script has run.
 */
function preloadPage(): Plugin {
  return {
    name: "preload-page",
    apply: "build",
    transformIndexHtml: {
      order: "post",
      handler(_html, { bundle }) {
        const files = Object.values(bundle ?? {})
        const scripts = (page: string) => {
          const chunk = files.find((f) => f.type === "chunk" && f.facadeModuleId?.endsWith(page))
          if (chunk?.type !== "chunk") throw new Error(`preload-page: no chunk for ${page}`)
          return [chunk.fileName, ...chunk.imports.filter((name) => !(bundle?.[name]?.type === "chunk" && bundle[name].isEntry))]
        }
        const pages = { "/": scripts("/src/App.tsx"), "/request": scripts("/src/request/RequestPage.tsx") }
        return [{
          tag: "script",
          injectTo: "head",
          children: `(function(){
      var files = !location.hostname.startsWith('ops.') && ${JSON.stringify(pages)}[location.pathname];
      if (!files) return;
      files.forEach(function (f) { var l = document.createElement('link'); l.rel = 'modulepreload'; l.href = '/' + f; document.head.appendChild(l); });
    })()`,
        }]
      },
    },
  }
}

export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
    preloadPage(),
    ViteImageOptimizer({
      includePublic: false,
      logStats: true,
      png: { quality: 80 },
      jpeg: { quality: 80 },
      jpg: { quality: 80 },
    }),
  ],
  base: "/",
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src"),
    },
  },
})