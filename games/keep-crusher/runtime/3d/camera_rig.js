/**
 * Keep Crusher — Unrestricted 3D Battlefield Camera Rig + Full-Map Zoom + PiP Impact Cam
 * Supports:
 * - Mouse Scroll Wheel from close-up (9m) behind siege engine to full diorama overview (95m)!
 * - Right-Click Drag 360° orbit + WASD pan + Q/E yaw
 * - [C] Siege Engine View, [F] Frame Fortress, [M] Full Overview Toggle, [Shift] Spyglass Zoom
 * - Smooth projectile chase tracking + dynamic collapse shake + Picture-in-Picture Impact Cam
 */

import * as THREE from 'three';

export class SiegeCameraRig {
  constructor(aspect = 16 / 9) {
    this.camera = new THREE.PerspectiveCamera(48, aspect, 0.4, 420);
    this.pipCamera = new THREE.PerspectiveCamera(42, 16 / 10, 0.5, 220);

    // Spherical coordinates around target (azimuth 0 = looking from -X toward +X!)
    this.target = new THREE.Vector3(-14, 3.8, 0);
    this.desiredTarget = new THREE.Vector3(-14, 3.8, 0);

    this.azimuth = Math.PI; // Camera placed at -X side looking toward +X
    this.desiredAzimuth = Math.PI;
    this.elevation = 0.28; // ~16 degrees above horizon
    this.desiredElevation = 0.28;
    this.distance = 22.0;
    this.desiredDistance = 22.0;

    this.minDistance = 8.5;
    this.maxDistance = 96.0;
    this.isWorkshopView = false;

    this.baseFov = 48;
    this.fovPunch = 0;
    this.spyglassActive = false;
    this.overviewActive = false;
    this.trackingProjectile = false;

    this.shakeTrauma = 0;
    this.shakeTime = 0;

    this.pipTarget = new THREE.Vector3(17.5, 3.5, 0);
    this.pipCamera.position.set(5.5, 12.5, 16.5);
    this.pipCamera.lookAt(this.pipTarget);

    this.snapBehindSiege(true);
  }

  setAspect(aspect) {
    this.camera.aspect = aspect;
    this.camera.updateProjectionMatrix();
  }

  snapBehindSiege(instant = false) {
    this.isWorkshopView = false;
    this.overviewActive = false;
    this.trackingProjectile = false;
    this.desiredTarget.set(-15.5, 4.2, 0);
    this.desiredAzimuth = Math.PI; // Behind -26 camp looking +X
    this.desiredElevation = 0.24;
    this.desiredDistance = 19.5;
    if (instant) this._applyInstant();
  }

  frameFortress(instant = false) {
    this.isWorkshopView = false;
    this.overviewActive = false;
    this.trackingProjectile = false;
    this.desiredTarget.set(17.2, 4.2, 0);
    this.desiredAzimuth = Math.PI * 0.78;
    this.desiredElevation = 0.34;
    this.desiredDistance = 24.5;
    if (instant) this._applyInstant();
  }

  toggleOverview() {
    this.isWorkshopView = false;
    this.overviewActive = !this.overviewActive;
    this.trackingProjectile = false;
    if (this.overviewActive) {
      this.desiredTarget.set(-2.5, 2.0, 0);
      this.desiredAzimuth = Math.PI * 0.62;
      this.desiredElevation = 0.56;
      this.desiredDistance = 68.0;
    } else {
      this.snapBehindSiege(false);
    }
    return this.overviewActive;
  }

  setWorkshopTurntableView() {
    this.isWorkshopView = true;
    this.overviewActive = false;
    this.trackingProjectile = false;
    this.desiredTarget.set(0, 2.0, 0);
    this.desiredAzimuth = 0.65;
    this.desiredElevation = 0.28;
    this.desiredDistance = 11.2;
    this._applyInstant();
  }

  setArchitectView() {
    this.isWorkshopView = false;
    this.overviewActive = false;
    this.trackingProjectile = false;
    this.desiredTarget.set(18.0, 3.0, 0);
    this.desiredAzimuth = Math.PI * 0.72;
    this.desiredElevation = 0.52;
    this.desiredDistance = 28.0;
    this._applyInstant();
  }

  setSpyglass(active) {
    this.spyglassActive = Boolean(active);
  }

  zoomByWheel(deltaY) {
    this.trackingProjectile = false;
    const step = deltaY * 0.032;
    const minD = this.isWorkshopView ? 7.5 : this.minDistance;
    const maxD = this.isWorkshopView ? 16.5 : this.maxDistance;
    this.desiredDistance = Math.max(minD, Math.min(maxD, this.desiredDistance + step));
  }

  orbitByDrag(dx, dy) {
    this.trackingProjectile = false;
    this.desiredAzimuth -= dx * 0.0065;
    this.desiredElevation = Math.max(0.06, Math.min(1.38, this.desiredElevation + dy * 0.0055));
  }

  addShake(amount = 0.45) {
    // Accessibility: Reduced Camera Shake scales trauma and drops the FOV punch.
    const scale = this.shakeScale ?? 1.0;
    this.shakeTrauma = Math.min(1.0, this.shakeTrauma + amount * scale);
    if (amount >= 0.35 && scale >= 0.99) {
      this.fovPunch = -2.8;
    }
  }

  /**
   * Kill-cam: slow orbit around a world point at close range (used for the final objective /
   * the Iron King). Ends when stopKillCam() is called or after the given seconds.
   */
  startKillCam(pos, seconds = 2.2) {
    this.killCam = { pos: new THREE.Vector3(pos[0], Math.max(1.6, pos[1]), pos[2]), t: 0, dur: seconds, startAz: this.azimuth };
    this.trackingProjectile = false;
    this.overviewActive = false;
  }

  stopKillCam() {
    this.killCam = null;
  }

  pinchZoom(scaleDelta) {
    this.trackingProjectile = false;
    const minD = this.isWorkshopView ? 7.5 : this.minDistance;
    const maxD = this.isWorkshopView ? 16.5 : this.maxDistance;
    this.desiredDistance = Math.max(minD, Math.min(maxD, this.desiredDistance / Math.max(0.2, scaleDelta)));
  }

  trackProjectilePos(pos) {
    if (this.overviewActive) return;
    this.trackingProjectile = true;
    // Follow projectile smoothly up to fortress center so impact stays framed dramatically
    const clampedX = Math.min(20.5, Math.max(-22.0, pos[0] * 0.85 + 2.0));
    const clampedY = Math.max(2.6, Math.min(16.0, pos[1] * 0.72));
    this.desiredTarget.set(clampedX, clampedY, pos[2] * 0.7);
    this.desiredDistance = Math.max(16.5, Math.min(this.desiredDistance, 29.0));

    // Also point PiP Impact Camera ahead at the castle impact region
    this.pipTarget.lerp(
      new THREE.Vector3(Math.max(12.5, pos[0]), Math.max(2.5, Math.min(9.0, pos[1] * 0.6)), pos[2] * 0.6),
      0.16
    );
    this.pipCamera.position.set(4.5, 13.5, 16.5);
    this.pipCamera.lookAt(this.pipTarget);
  }

  focusCollapseZone(pos) {
    this.desiredTarget.set(pos[0], Math.max(2.8, pos[1]), pos[2]);
    this.desiredDistance = 20.0;
    this.desiredElevation = 0.32;
    this.pipTarget.set(pos[0], Math.max(2.5, pos[1]), pos[2]);
    this.pipCamera.lookAt(this.pipTarget);
  }

  _applyInstant() {
    this.target.copy(this.desiredTarget);
    this.azimuth = this.desiredAzimuth;
    this.elevation = this.desiredElevation;
    this.distance = this.desiredDistance;
    this._computeCameraTransform(0);
  }

  update(dt, keysDown = new Set()) {
    const panSpeed = (14 + this.distance * 0.32) * dt;
    // Forward direction projected onto XZ plane
    const fwdX = -Math.cos(this.azimuth);
    const fwdZ = -Math.sin(this.azimuth);
    const rightX = -fwdZ;
    const rightZ = fwdX;

    if (keysDown.has('KeyW')) {
      this.trackingProjectile = false;
      this.desiredTarget.x += fwdX * panSpeed;
      this.desiredTarget.z += fwdZ * panSpeed;
    }
    if (keysDown.has('KeyS')) {
      this.trackingProjectile = false;
      this.desiredTarget.x -= fwdX * panSpeed;
      this.desiredTarget.z -= fwdZ * panSpeed;
    }
    if (keysDown.has('KeyD')) {
      this.trackingProjectile = false;
      this.desiredTarget.x += rightX * panSpeed;
      this.desiredTarget.z += rightZ * panSpeed;
    }
    if (keysDown.has('KeyA')) {
      this.trackingProjectile = false;
      this.desiredTarget.x -= rightX * panSpeed;
      this.desiredTarget.z -= rightZ * panSpeed;
    }
    if (keysDown.has('KeyQ')) {
      this.desiredAzimuth += 1.45 * dt;
    }
    if (keysDown.has('KeyE')) {
      this.desiredAzimuth -= 1.45 * dt;
    }

    if (this.killCam) {
      const k = this.killCam;
      k.t += dt;
      this.desiredTarget.copy(k.pos);
      this.desiredDistance = 11.5;
      this.desiredElevation = 0.26;
      this.desiredAzimuth = k.startAz + k.t * 0.55;
      if (k.t >= k.dur) this.killCam = null;
    }

    // Clamp target within war-table diorama bounds
    this.desiredTarget.x = Math.max(-36, Math.min(34, this.desiredTarget.x));
    this.desiredTarget.z = Math.max(-20, Math.min(20, this.desiredTarget.z));

    const smooth = 1 - Math.exp(-8.5 * dt);
    this.target.lerp(this.desiredTarget, smooth);
    this.azimuth += (this.desiredAzimuth - this.azimuth) * smooth;
    this.elevation += (this.desiredElevation - this.elevation) * smooth;
    this.distance += (this.desiredDistance - this.distance) * smooth;

    if (Math.abs(this.fovPunch) > 0.01) {
      this.fovPunch *= Math.exp(-9.0 * dt);
    } else {
      this.fovPunch = 0;
    }
    const targetFov = (this.spyglassActive ? 23 : this.baseFov) + this.fovPunch;
    if (Math.abs(this.camera.fov - targetFov) > 0.04) {
      this.camera.fov += (targetFov - this.camera.fov) * smooth;
      this.camera.updateProjectionMatrix();
    }

    this._computeCameraTransform(dt);
  }

  _computeCameraTransform(dt) {
    const cosE = Math.cos(this.elevation);
    const sinE = Math.sin(this.elevation);
    const cx = this.target.x + this.distance * cosE * Math.cos(this.azimuth);
    const cy = Math.max(1.1, this.target.y + this.distance * sinE);
    const cz = this.target.z + this.distance * cosE * Math.sin(this.azimuth);

    let sx = 0,
      sy = 0,
      sz = 0;
    if (this.shakeTrauma > 0.001) {
      this.shakeTime += dt * 42;
      const mag = this.shakeTrauma * this.shakeTrauma * 0.85;
      sx = Math.sin(this.shakeTime * 1.1) * mag;
      sy = Math.cos(this.shakeTime * 1.7) * mag;
      sz = Math.sin(this.shakeTime * 1.3) * mag;
      this.shakeTrauma = Math.max(0, this.shakeTrauma - dt * 1.55);
    }

    this.camera.position.set(cx + sx, cy + sy, cz + sz);
    this.camera.lookAt(this.target);
  }
}
