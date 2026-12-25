import { expect, it } from 'vitest'
import { getHospitalLandingCenter, HOSPITAL_LANDING_CENTER_OFFSET } from '../../src/utils/hospitalLandingUtils.js'

it('[U10005] unarmed hospital destination maps the visible roof pad, not the footprint center', () => {
  expect(HOSPITAL_LANDING_CENTER_OFFSET).toEqual({ x: 27.5, y: 21.5 })
  expect(getHospitalLandingCenter({ type: 'hospital', x: 20, y: 27, width: 3, height: 3 })).toEqual({ x: 667.5, y: 885.5 })
})

it('[U10006] invalid artwork footprint inputs cannot produce a landing position', () => {
  const hospital = { type: 'hospital', x: 2, y: 2, width: 3, height: 3 }
  expect(getHospitalLandingCenter({ ...hospital, type: 'vehicleWorkshop' })).toBeNull()
  expect(getHospitalLandingCenter({ ...hospital, width: 0 })).toBeNull()
  expect(getHospitalLandingCenter({ ...hospital, x: NaN })).toBeNull()
})
