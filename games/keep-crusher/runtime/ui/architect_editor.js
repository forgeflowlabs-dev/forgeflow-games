/**
 * Keep Crusher — Castle Architect 3D Snap-Grid Sandbox Editor
 * Upgraded with 30-step Undo Stack (Ctrl+Z), Hover-Red Delete Preview, Clear Confirmation,
 * Rotation-aware Blueprint Ghost, Distinct Palette Icons & Share Codes!
 */

import * as THREE from 'three';
import { encodeCastleShareCode, decodeCastleShareCode } from '../sim/scoring.js';
import { barrelsEnabled } from '../data/balance.js';

export const ARCHITECT_PALETTE = [
  { kind: 'block', id: 'stone_pillar', label: 'Stone Pillar', icon: 'pillar', size: [0.85, 2.5, 0.85], isKeystone: true },
  { kind: 'block', id: 'timber_beam', label: 'Timber Lintel', icon: 'beam', size: [3.4, 0.45, 3.4], isKeystone: false },
  { kind: 'block', id: 'plank_scaffold', label: 'Wood Scaffold', icon: 'beam', size: [1.8, 1.8, 1.8], isKeystone: false },
  { kind: 'block', id: 'iron_vault', label: 'Iron Wall', icon: 'pillar', size: [1.1, 2.6, 2.2], isKeystone: true },
  { kind: 'block', id: 'slate_roof', label: 'Gable Roof', icon: 'castle', size: [3.4, 0.85, 1.6], isKeystone: false },
  { kind: 'block', id: 'ice_block', label: 'Glacier Pier', icon: 'pillar', size: [0.9, 2.4, 0.9], isKeystone: true },
  { kind: 'block', id: 'alchemist_barrel', label: 'Powder Keg', icon: 'barrel', size: [0.86, 1.1, 0.86], isKeystone: false },
  { kind: 'entity', id: 'guard', label: 'Royal Guard', icon: 'shield', size: [0.8, 1.35, 0.8] },
  { kind: 'entity', id: 'captain', label: 'Captain', icon: 'shield', size: [0.9, 1.52, 0.9] },
  { kind: 'entity', id: 'banner', label: 'War Banner', icon: 'banner', size: [0.7, 2.2, 0.7] },
  { kind: 'entity', id: 'chest', label: 'Treasure', icon: 'chest', size: [1.05, 0.78, 0.75] },
  { kind: 'entity', id: 'crown_vault', label: 'King Vault', icon: 'crown', size: [1.5, 1.6, 1.5] }
];

export class CastleArchitectEditor {
  constructor(sceneRenderer) {
    this.sceneRenderer = sceneRenderer;
    this.active = false;
    this.selectedToolIndex = 0;
    this.deleteMode = false;
    this.rotY = 0;
    this.biome = 'greenwood';
    this.castleName = 'Ironhold Custom Keep';

    this.blocks = [];
    this.entities = [];
    this.undoStack = [];
    this.nextId = 1;

    this.raycaster = new THREE.Raycaster();
    this.groundPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);

    this.loadStarterTemplate(false);
  }

  _pushUndoSnapshot() {
    this.undoStack.push({
      blocks: structuredClone(this.blocks),
      entities: structuredClone(this.entities)
    });
    if (this.undoStack.length > 30) {
      this.undoStack.shift();
    }
  }

  undo() {
    if (this.undoStack.length === 0) return false;
    const prev = this.undoStack.pop();
    this.blocks = prev.blocks;
    this.entities = prev.entities;
    return true;
  }

  loadStarterTemplate(recordUndo = true) {
    if (recordUndo) this._pushUndoSnapshot();
    this.blocks = [
      { id: 'arch_1', material: 'stone_pillar', pos: [15.0, 1.25, -1.3], size: [0.85, 2.5, 0.85], rotY: 0, isKeystone: true },
      { id: 'arch_2', material: 'stone_pillar', pos: [15.0, 1.25, 1.3], size: [0.85, 2.5, 0.85], rotY: 0, isKeystone: true },
      { id: 'arch_3', material: 'stone_pillar', pos: [17.6, 1.25, -1.3], size: [0.85, 2.5, 0.85], rotY: 0, isKeystone: false },
      { id: 'arch_4', material: 'stone_pillar', pos: [17.6, 1.25, 1.3], size: [0.85, 2.5, 0.85], rotY: 0, isKeystone: false },
      { id: 'arch_5', material: 'timber_beam', pos: [16.3, 2.73, 0], size: [3.5, 0.45, 3.5], rotY: 0, isKeystone: false },
      { id: 'arch_6', material: 'alchemist_barrel', pos: [16.3, 0.56, 0], size: [0.86, 1.1, 0.86], rotY: 0, isKeystone: false }
    ].filter((b) => barrelsEnabled() || b.material !== 'alchemist_barrel');
    this.entities = [
      { id: 'arch_e1', type: 'crown_vault', pos: [16.3, 3.76, 0], rotY: Math.PI },
      { id: 'arch_e2', type: 'guard', pos: [14.0, 0.68, 0], rotY: 0 },
      { id: 'arch_e3', type: 'chest', pos: [19.4, 0.4, 0], rotY: Math.PI }
    ];
    this.nextId = 20;
  }

  clearAll() {
    this._pushUndoSnapshot();
    this.blocks = [];
    this.entities = [];
  }

  getSelectedTool() {
    return ARCHITECT_PALETTE[this.selectedToolIndex] || ARCHITECT_PALETTE[0];
  }

  rotateTool() {
    this.rotY = (this.rotY + Math.PI * 0.5) % (Math.PI * 2);
  }

  computeSnapPlacement(clientX, clientY) {
    const ndc = new THREE.Vector2(
      (clientX / window.innerWidth) * 2 - 1,
      -(clientY / window.innerHeight) * 2 + 1
    );
    this.raycaster.setFromCamera(ndc, this.sceneRenderer.cameraRig.camera);
    const hit = new THREE.Vector3();
    if (!this.raycaster.ray.intersectPlane(this.groundPlane, hit)) {
      return null;
    }

    const snap = 0.65;
    const gx = Math.max(6.0, Math.min(31.0, Math.round(hit.x / snap) * snap));
    const gz = Math.max(-13.0, Math.min(13.0, Math.round(hit.z / snap) * snap));

    const tool = this.getSelectedTool();
    const rotSwapped = Math.abs(Math.sin(this.rotY)) > 0.7;
    const sx = rotSwapped ? tool.size[2] : tool.size[0];
    const sy = tool.size[1];
    const sz = rotSwapped ? tool.size[0] : tool.size[2];

    let supportTopY = 0;
    for (const b of this.blocks) {
      const bx0 = b.pos[0] - b.size[0] * 0.48;
      const bx1 = b.pos[0] + b.size[0] * 0.48;
      const bz0 = b.pos[2] - b.size[2] * 0.48;
      const bz1 = b.pos[2] + b.size[2] * 0.48;
      const tx0 = gx - sx * 0.45;
      const tx1 = gx + sx * 0.45;
      const tz0 = gz - sz * 0.45;
      const tz1 = gz + sz * 0.45;
      if (tx0 <= bx1 && tx1 >= bx0 && tz0 <= bz1 && tz1 >= bz0) {
        const bTop = b.pos[1] + b.size[1] * 0.5 + 0.004;
        if (bTop > supportTopY) supportTopY = bTop;
      }
    }

    // Garrison pieces occupy space too: a new piece over a guard / vault / chest stacks on top of it
    // instead of spawning inside it (interpenetrating bodies explode apart when the siege starts).
    for (const e of this.entities) {
      const def = ARCHITECT_PALETTE.find((p) => p.kind === 'entity' && p.id === e.type);
      const es = def ? def.size : [1, 1.4, 1];
      const ex0 = e.pos[0] - es[0] * 0.48;
      const ex1 = e.pos[0] + es[0] * 0.48;
      const ez0 = e.pos[2] - es[2] * 0.48;
      const ez1 = e.pos[2] + es[2] * 0.48;
      const tx0 = gx - sx * 0.45;
      const tx1 = gx + sx * 0.45;
      const tz0 = gz - sz * 0.45;
      const tz1 = gz + sz * 0.45;
      if (tx0 <= ex1 && tx1 >= ex0 && tz0 <= ez1 && tz1 >= ez0) {
        const eTop = e.pos[1] + es[1] * 0.5 + 0.004;
        if (eTop > supportTopY) supportTopY = eTop;
      }
    }

    return {
      pos: [Number(gx.toFixed(3)), Number((supportTopY + sy * 0.5).toFixed(3)), Number(gz.toFixed(3))],
      size: [sx, sy, sz],
      tool
    };
  }

  _findHoveredPiece(clientX, clientY) {
    const ndc = new THREE.Vector2(
      (clientX / window.innerWidth) * 2 - 1,
      -(clientY / window.innerHeight) * 2 + 1
    );
    this.raycaster.setFromCamera(ndc, this.sceneRenderer.cameraRig.camera);
    const meshes = [
      ...Array.from(this.sceneRenderer.blockMeshes.entries()).map(([id, m]) => ({ kind: 'block', id, mesh: m })),
      ...Array.from(this.sceneRenderer.entityMeshes.entries()).map(([id, m]) => ({ kind: 'entity', id, mesh: m }))
    ];
    let best = null;
    let bestDist = Infinity;
    for (const item of meshes) {
      const hits = this.raycaster.intersectObject(item.mesh, true);
      if (hits.length > 0 && hits[0].distance < bestDist) {
        bestDist = hits[0].distance;
        best = item;
      }
    }
    return best;
  }

  updateGhostFromPointer(clientX, clientY) {
    if (!this.active) {
      this.sceneRenderer.architectGhost.visible = false;
      this.sceneRenderer.hoveredDeleteId = null;
      return;
    }

    if (this.deleteMode) {
      this.sceneRenderer.architectGhost.visible = false;
      const hovered = this._findHoveredPiece(clientX, clientY);
      this.sceneRenderer.hoveredDeleteId = hovered ? hovered.id : null;
      return;
    }

    this.sceneRenderer.hoveredDeleteId = null;
    const placement = this.computeSnapPlacement(clientX, clientY);
    if (!placement) {
      this.sceneRenderer.architectGhost.visible = false;
      return;
    }
    const ghost = this.sceneRenderer.architectGhost;
    ghost.visible = true;
    ghost.position.set(placement.pos[0], placement.pos[1], placement.pos[2]);
    ghost.scale.set(placement.size[0], placement.size[1], placement.size[2]);
  }

  handleCanvasClick(clientX, clientY) {
    if (!this.active) return false;

    if (this.deleteMode) {
      return this.deleteNearestAtPointer(clientX, clientY);
    }

    const placement = this.computeSnapPlacement(clientX, clientY);
    if (!placement) return false;

    this._pushUndoSnapshot();
    const { pos, size, tool } = placement;
    if (tool.kind === 'block') {
      this.blocks.push({
        id: `arch_${this.nextId++}`,
        material: tool.id,
        pos,
        size,
        rotY: 0,
        isKeystone: Boolean(tool.isKeystone && pos[1] - size[1] * 0.5 < 0.2)
      });
    } else {
      this.entities.push({
        id: `arch_e_${this.nextId++}`,
        type: tool.id,
        pos,
        rotY: ['guard', 'captain', 'alchemist', 'iron_king'].includes(tool.id) ? 0 : Math.PI // garrison faces -x (siege camp)
      });
    }
    return true;
  }

  deleteNearestAtPointer(clientX, clientY) {
    const best = this._findHoveredPiece(clientX, clientY);
    if (!best) return false;
    this._pushUndoSnapshot();
    if (best.kind === 'block') {
      this.blocks = this.blocks.filter((b) => b.id !== best.id);
    } else {
      this.entities = this.entities.filter((e) => e.id !== best.id);
    }
    this.sceneRenderer.hoveredDeleteId = null;
    return true;
  }

  toLevelDefinition() {
    const hasObjective = this.entities.some((e) => e.type !== 'chest');
    const entities = hasObjective
      ? this.entities
      : [...this.entities, { id: 'auto_vault', type: 'crown_vault', pos: [18.0, 0.82, 0], rotY: Math.PI }];

    return {
      id: 'architect_test',
      opNumber: 0,
      name: this.castleName || 'Custom Fortress',
      biome: this.biome,
      wind: [0, 0, 0],
      quiver: ['colossus_anvil', 'thunder_keg', 'drill', 'greek_fire', 'grapple', 'cluster'],
      starThresholds: [1500, 2800, 4200],
      briefing: 'Test Siege on your custom 3D Castle Architect creation!',
      blocks: structuredClone(this.blocks),
      entities: structuredClone(entities),
      constraints: []
    };
  }

  exportShareCode() {
    return encodeCastleShareCode({
      name: this.castleName,
      biome: this.biome,
      blocks: this.blocks,
      entities: this.entities
    });
  }

  importShareCode(code) {
    this._pushUndoSnapshot();
    const decoded = decodeCastleShareCode(code);
    this.castleName = decoded.name;
    this.biome = decoded.biome;
    this.blocks = decoded.blocks;
    this.entities = decoded.entities;
    return decoded;
  }
}
