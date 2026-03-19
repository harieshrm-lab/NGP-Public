/**
 * Process viewport image for "See Only Cells": normalize whitish background to white,
 * and optionally remove or adjust pink/rose (eosin) stain. Reports progress 0–100.
 */

export interface SeeOnlyCellsOptions {
  normalizeBg: boolean
  normalizeBgScale: number // 0–100
  pinkAdjust: boolean
  pinkScale: number // 0 = remove pink, 100 = leave as is, can go higher to enhance
}

function luminance(r: number, g: number, b: number): number {
  return (0.299 * r + 0.587 * g + 0.114 * b)
}

function isWhitish(r: number, g: number, b: number, threshold = 0.85): boolean {
  const L = luminance(r, g, b) / 255
  const s = 1 - (Math.min(r, g, b) / 255) / (Math.max(r, g, b) / 255 || 1)
  return L >= threshold && s < 0.4
}

function isPinkish(r: number, g: number, b: number): boolean {
  return r > 120 && r >= g && r >= b && (r - b) > 20 && (r - g) > 10
}

function yieldToMain(): Promise<void> {
  return new Promise((resolve) => {
    requestAnimationFrame(() => resolve())
  })
}

/**
 * Process image data in place. Reports progress via onProgress(step, pct). Yields so UI updates.
 */
export async function processSeeOnlyCells(
  data: ImageData,
  options: SeeOnlyCellsOptions,
  onProgress?: (step: string, pct: number) => void
): Promise<void> {
  const { data: buf, width, height } = data
  const totalSteps = (options.normalizeBg ? 1 : 0) + (options.pinkAdjust ? 1 : 0) || 1
  const ROW_CHUNK = Math.max(1, Math.floor(height / 20))
  let stepIndex = 0

  function report(step: string, pct: number) {
    const stepPct = totalSteps > 0 ? (stepIndex / totalSteps) * 100 + (pct / totalSteps) : pct
    onProgress?.(step, Math.min(100, Math.round(stepPct)))
  }

  if (options.normalizeBg && options.normalizeBgScale > 0) {
    const k = options.normalizeBgScale / 100
    const threshold = 0.75 + 0.2 * (1 - k)
    for (let row = 0; row < height; row += ROW_CHUNK) {
      const endRow = Math.min(row + ROW_CHUNK, height)
      for (let y = row; y < endRow; y++) {
        for (let x = 0; x < width; x++) {
          const i = (y * width + x) * 4
          const r = buf[i]
          const g = buf[i + 1]
          const b = buf[i + 2]
          if (isWhitish(r, g, b, threshold)) {
            const push = k * (1 - luminance(r, g, b) / 255)
            buf[i] = Math.round(r + (255 - r) * push)
            buf[i + 1] = Math.round(g + (255 - g) * push)
            buf[i + 2] = Math.round(b + (255 - b) * push)
          }
        }
      }
      report('Normalizing background…', (endRow / height) * 100)
      await yieldToMain()
    }
    stepIndex++
  }

  if (options.pinkAdjust) {
    const scale = options.pinkScale / 100
    for (let row = 0; row < height; row += ROW_CHUNK) {
      const endRow = Math.min(row + ROW_CHUNK, height)
      for (let y = row; y < endRow; y++) {
        for (let x = 0; x < width; x++) {
          const i = (y * width + x) * 4
          const r = buf[i]
          const g = buf[i + 1]
          const b = buf[i + 2]
          if (isPinkish(r, g, b)) {
            const L = luminance(r, g, b)
            if (scale <= 1) {
              const blend = 1 - scale
              buf[i] = Math.round(r * (1 - blend) + L * blend)
              buf[i + 1] = Math.round(g * (1 - blend) + L * blend)
              buf[i + 2] = Math.round(b * (1 - blend) + L * blend)
            } else {
              const boost = Math.min(1.5, (scale - 1) * 2 + 1)
              buf[i] = Math.min(255, Math.round(r * boost))
              buf[i + 1] = Math.min(255, Math.round(g * (1 + (boost - 1) * 0.5)))
              buf[i + 2] = Math.min(255, Math.round(b * (1 + (boost - 1) * 0.5)))
            }
          }
        }
      }
      report('Adjusting pink / rose…', (endRow / height) * 100)
      await yieldToMain()
    }
    stepIndex++
  }

  onProgress?.('Done', 100)
}
