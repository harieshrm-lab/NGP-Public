/**
 * Generates a simple pinkish biopsy-like 3D shape and returns a GLB blob URL.
 * Uses Three.js Scene + Mesh + GLTFExporter (no server).
 */

import * as THREE from 'three'
import { GLTFExporter } from 'three/examples/jsm/exporters/GLTFExporter.js'

const PINK_COLOR = 0xe8b4b8
const ROUGHNESS = 0.85
const METALNESS = 0.08

export function createDemoBiopsyBlobUrl(): Promise<string> {
  const scene = new THREE.Scene()

  // Biopsy-like shape: rounded box (sphere stretched slightly for organic look)
  const geometry = new THREE.SphereGeometry(0.5, 32, 24, 0, Math.PI * 2, 0, Math.PI * 0.85)
  const material = new THREE.MeshStandardMaterial({
    color: new THREE.Color(PINK_COLOR),
    roughness: ROUGHNESS,
    metalness: METALNESS,
  })
  const mesh = new THREE.Mesh(geometry, material)
  mesh.castShadow = true
  mesh.receiveShadow = true
  scene.add(mesh)

  return new Promise((resolve, reject) => {
    const exporter = new GLTFExporter()
    exporter.parse(
      scene,
      (result: unknown) => {
        if (result instanceof ArrayBuffer) {
          const blob = new Blob([result], { type: 'model/gltf-binary' })
          resolve(URL.createObjectURL(blob))
        } else {
          reject(new Error('Expected binary GLB'))
        }
      },
      reject,
      { binary: true }
    )
  })
}
