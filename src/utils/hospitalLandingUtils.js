import { TILE_SIZE } from '../config.js'

// The unaltered 192×192 Hospital art has a circular roof pad centered at
// approximately (55,43). The building renderer maps the whole image into the
// footprint (96×96 logical pixels for the normal 3×3 building), not an opaque
// bounding box. Keep the image anchor independent of the building centroid.
export const HOSPITAL_PAD_ART_CENTER = Object.freeze({ x: 55, y: 43 })
export const HOSPITAL_LANDING_CENTER_OFFSET = Object.freeze({ x: 27.5, y: 21.5 })

export function getHospitalLandingCenter(hospital) {
  if (hospital?.type !== 'hospital' || !Number.isFinite(hospital.x) || !Number.isFinite(hospital.y) ||
    !Number.isFinite(hospital.width) || hospital.width <= 0 || !Number.isFinite(hospital.height) || hospital.height <= 0) return null
  return {
    x: hospital.x * TILE_SIZE + hospital.width * TILE_SIZE * HOSPITAL_PAD_ART_CENTER.x / 192,
    y: hospital.y * TILE_SIZE + hospital.height * TILE_SIZE * HOSPITAL_PAD_ART_CENTER.y / 192
  }
}
