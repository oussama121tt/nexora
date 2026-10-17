/**
 * NEXORA-FIX2 §2C.23 — limites de la caméra de salle selon l'interrupteur `?orbit=0|1`.
 * `orbit=0` : limites actuelles (ROOM_CAMERA), comportement inchangé.
 * `orbit=1` (défaut) : azimut ±60°, polaire 70 à 100°, distance 2 à 7 m, sans pan.
 */
import { ROOM_CAMERA } from '../config.js';
import { readSwitchFromLocation } from '../utils/urlSwitch.js';

export const ORBIT_ENABLED_DEFAULT = true;

export interface RoomCameraLimits {
  readonly position: readonly [number, number, number];
  readonly target: readonly [number, number, number];
  readonly fov: number;
  readonly azimuthDeg: readonly [number, number];
  readonly polarDeg: readonly [number, number];
  readonly distance: readonly [number, number];
}

/** Limites élargies (§2C.23 étape 1b) ; bornes polaires 72–96° (bord vide au-dessus du plafond et au ras du sol). */
export const ROOM_CAMERA_ORBIT: RoomCameraLimits = {
  position: ROOM_CAMERA.position,
  target: ROOM_CAMERA.target,
  fov: ROOM_CAMERA.fov,
  azimuthDeg: [-60, 60],
  // 72° (et non 70°) : à 7 m, 70° place la caméra à 3,64 m, au-dessus du plafond (3,6 m) ; capture 2C.23.
  // 96° (et non 100°) : à 7 m, 100° place la caméra à 3 cm du sol, la salle n'est plus lisible (capture 2C.23).
  polarDeg: [72, 96],
  distance: [2, 7],
};

/** Vrai si la caméra libre est active (`?orbit=0` la désactive). */
export function orbitEnabled(): boolean {
  return readSwitchFromLocation('orbit', ORBIT_ENABLED_DEFAULT);
}

/** Limites en vigueur : celles de la salle actuelle (`orbit=0`) ou les limites libres. */
export function roomCameraLimits(orbit: boolean = orbitEnabled()): RoomCameraLimits {
  return orbit ? ROOM_CAMERA_ORBIT : ROOM_CAMERA;
}
