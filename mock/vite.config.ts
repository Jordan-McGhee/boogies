import { defineConfig, mergeConfig } from "vite"
import base from "../vite.config"
export default mergeConfig(base as object, defineConfig({ root: __dirname, base: "./", envDir: "..", publicDir: false, build: { outDir: "/tmp/mock/dist", emptyOutDir: true, assetsInlineLimit: 1e8, cssCodeSplit: false, modulePreload: false, rollupOptions: { output: { inlineDynamicImports: true } } } }))
