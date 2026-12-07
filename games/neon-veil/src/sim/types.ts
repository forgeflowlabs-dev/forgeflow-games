import type { Quaternion, Vector3 } from 'three';
import type { FlightInput, FlightState } from './flight';
import type { HullDef, WeaponId } from './config';

export type ShipKind = 'player' | 'bot' | 'wing' | 'boss' | 'freighter' | 'turret';
export type AiState = 'patrol' | 'hunt' | 'attack' | 'flank' | 'evade' | 'cover' | 'disengage' | 'avoid' | 'follow';

export interface LockState { target: number; t: number; locked: boolean }
export interface AIMem {
  state: AiState; target: number; think: number; wp: Vector3; stateT: number;
  flankSide: number; cover: Vector3 | null; evadeDir: Vector3; skill: number; leader: number;
  fireWin: number; fireOK: boolean; lastHp: number; avoidT: number; path: Vector3[]; pathI: number;
}
export interface Ship {
  id: number; kind: ShipKind; team: number; hull: HullDef; name: string; tag: string;
  f: FlightState;
  hp: number; maxHp: number; shield: number; maxShield: number; shieldDelay: number;
  aegis: number; aegisCd: number; emp: number;
  ammo: Record<WeaponId, number>; sel: WeaponId; cd: Record<string, number>; heat: number; overheat: number;
  input: FlightInput; fire: boolean;
  alive: boolean; respawn: number; invuln: number;
  kills: number; deaths: number; score: number; damageDealt: number;
  ai: AIMem | null; lock: LockState; incoming: number; lastAttacker: number; lastHitT: number;
  dmgMul: number; dmgTakenMul: number; speedMul: number; energyMul: number;
  parent: number; offset: Vector3 | null;
  parts: { x: number; y: number; z: number; r: number }[] | null;
  trail: number; paint: number;
  boss: { phase: number; t: number; beamT: number } | null;
  turretAim: Vector3;
  ringsPassed: number; spawnPos: Vector3;
}
export interface Projectile {
  id: number; kind: WeaponId; owner: number; team: number;
  pos: Vector3; prev: Vector3; vel: Vector3; life: number; age: number; target: number; dmg: number; alive: boolean; bait: number;
}
export interface Pickup { id: number; kind: string; pos: Vector3; respawn: number; active: boolean; temp: boolean }
export interface Ring { id: number; pos: Vector3; quat: Quaternion; passed: boolean; active: boolean; idx: number; radius: number }

export type SimEvent =
  | { t: 'shot'; ship: number; weapon: WeaponId; pos: Vector3; dir: Vector3 }
  | { t: 'rail'; ship: number; from: Vector3; to: Vector3 }
  | { t: 'hit'; victim: number; attacker: number; pos: Vector3; amount: number; shield: boolean; weapon: WeaponId | 'collision' }
  | { t: 'explode'; pos: Vector3; radius: number; kind: 'ship' | 'missile' | 'flak' | 'mine' | 'emp' | 'capital' | 'small' }
  | { t: 'kill'; victim: number; killer: number; weapon: WeaponId | 'collision' | 'bounds' }
  | { t: 'spawn'; ship: number }
  | { t: 'lock'; ship: number; target: number; locked: boolean }
  | { t: 'warn'; ship: number; kind: 'missile' | 'bounds' | 'lowhp' | 'beam' }
  | { t: 'pickup'; ship: number; kind: string }
  | { t: 'ring'; ship: number; idx: number; total: number }
  | { t: 'decoy'; ship: number; pos: Vector3 }
  | { t: 'emp'; ship: number; pos: Vector3 }
  | { t: 'crash'; ship: number; pos: Vector3; speed: number }
  | { t: 'boss'; phase: number; text: string }
  | { t: 'shieldblock'; ship: number; pos: Vector3 }
  | { t: 'msg'; text: string };

export interface PlayerControls {
  flight: FlightInput;
  fire: boolean;
  select: WeaponId | null;
  cycle: number;
  shield: boolean;
  decoy: boolean;
  assist: boolean;
}
