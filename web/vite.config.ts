import { readFileSync } from 'node:fs'
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// GRID data license: only the judge excerpt (`export.py --judge`) may be copied into dist/. A full export stays local to `npm run dev`.
function judgeExport() {
  try {
    return JSON.parse(readFileSync(new URL('./public/data/index.json', import.meta.url), 'utf8')).mode === 'judge'
  } catch {
    return false
  }
}

export default defineConfig({
  plugins: [react()],
  build: { copyPublicDir: judgeExport() },
})
