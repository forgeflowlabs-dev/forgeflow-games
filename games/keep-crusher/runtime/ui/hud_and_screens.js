/**
 * Keep Crusher — AAA UI Screens, 3D Workshop Armory, Architect Toolbar, Pause Menu & Battle HUD
 *
 * STRICT UX ENFORCEMENT:
 * - Zero preset arc buttons (NO FLAT / ARC / LOB anywhere).
 * - Short ~0.8s launch guide only + live cursor aim chord + interactive power bar.
 * - Coalesced & 2D screen-space de-overlapped floating combat popups!
 */

import {
  SIEGE_ENGINES,
  PAYLOAD_TYPES,
  WORKSHOP_UPGRADES,
  SIEGE_PERKS,
  COMMANDER_WAR_POWERS,
  CAMPAIGN_UNLOCK_MILESTONES
} from '../data/siege_arsenal.js';
import { getUpgradeCost, isMilestoneOwned } from '../sim/scoring.js';
import { ARCHITECT_PALETTE } from './architect_editor.js';
import { FEATURES } from '../data/features.js';
import { barrelsEnabled } from '../data/balance.js';
import { HERALDIC_ICONS, renderWindCompassSvg } from './heraldic_icons.js';
import { DEFAULT_BINDINGS, keyLabel } from './settings_ui.js';

export class SiegeUIManager {
  constructor(callbacks) {
    this.callbacks = callbacks;
    this.screenLayer = document.getElementById('ui-screen-layer');
    this.hudLayer = document.getElementById('ui-battle-hud');
    this.popupLayer = document.getElementById('ui-popups-layer');
    this.spyglassOverlay = document.getElementById('ui-spyglass-overlay');
    this.pipFrame = document.getElementById('ui-pip-frame');
    this.modalLayer = document.getElementById('ui-modal-layer');
    this.aimReticleEl = document.getElementById('ui-aim-reticle');

    this.workshopPreviewPayload = 'boulder';
    this.activePopups = [];
    this.clearConfirmArmed = false;

    this._powerDragHandler = null;
    window.addEventListener('pointermove', (ev) => {
      if (this._powerDragHandler) this._powerDragHandler(ev);
    });
    window.addEventListener('pointerup', () => {
      this._powerDragHandler = null;
    });
    window.addEventListener('pointercancel', () => {
      this._powerDragHandler = null;
    });
  }

  clearPopups() {
    for (const p of this.activePopups) {
      p.el.remove();
    }
    this.activePopups = [];
    if (this.popupLayer) this.popupLayer.innerHTML = '';
  }

  hideAllScreens() {
    this.clearPopups();
    this.screenLayer.innerHTML = '';
    this.screenLayer.classList.add('hidden');
    this.hudLayer.classList.add('hidden');
    this.modalLayer.innerHTML = '';
    this.modalLayer.dataset.kind = '';
    this.modalLayer.classList.add('hidden');
    this.pipFrame.classList.add('hidden');
    this.spyglassOverlay.classList.add('hidden');
    if (this.aimReticleEl) this.aimReticleEl.classList.add('hidden');
  }

  renderTitleScreen(profile) {
    this.hideAllScreens();
    this.screenLayer.classList.remove('hidden');

    const totalStars = Object.values(profile.campaignStars || {}).reduce((a, b) => a + b, 0);
    const activeEng = SIEGE_ENGINES[profile.selectedEngine] || SIEGE_ENGINES.trebuchet;

    // Find next un-claimed Campaign Unlock Milestone for progression hook!
    let nextMilestoneTxt = 'All Mythic Launchers & Ordnance Unlocked!';
    for (const [opNum, reward] of Object.entries(CAMPAIGN_UNLOCK_MILESTONES)) {
      if (!isMilestoneOwned(profile, opNum, reward)) {
        nextMilestoneTxt = `Op ${opNum} Unlocks: ${reward.label}`;
        break;
      }
    }

    this.screenLayer.innerHTML = `
      <div class="title-screen-layout">
        <div class="title-hero-card">
          <div class="studio-crest">${HERALDIC_ICONS.anvil} FORGEFLOW GAMES • LIVE SIEGE THEATRE</div>
          <h1 class="game-logo-title">KEEP CRUSHER</h1>
          <div class="title-ornate-divider"><span>✦</span></div>
          <p class="game-logo-subtitle">
            3D Medieval Siege Physics Demolition • Elemental War-Engines • Load-Bearing Castle Collapse
          </p>

          <div class="title-stats-strip">
            <span>${HERALDIC_ICONS.crown} <strong>${profile.crownGold}</strong> Gold</span>
            <span>★ <strong>${totalStars}/60</strong></span>
            <span>${HERALDIC_ICONS.anvil} <strong>${profile.unlockedEngines.length}/6</strong> Launchers</span>
            <span>${HERALDIC_ICONS.bolt} <strong>${profile.unlockedPayloads.length}/9</strong> Ordnance</span>
          </div>

          <div class="title-next-unlock-banner">
            <span class="unlock-spark">★</span>
            <div>
              <small>ACTIVE LAUNCHER: <strong>${activeEng.name.toUpperCase()}</strong> (${activeEng.passiveName})</small>
              <div>${nextMilestoneTxt}</div>
            </div>
          </div>

          <div class="title-menu-buttons">
            <button class="btn-primary-siege" id="btn-nav-campaign">
              <span class="btn-title-row">${HERALDIC_ICONS.map} CONQUEST CAMPAIGN</span>
              <small>20 Castles • Earn Dragon-Maw, Stormcaller Ballista & Hellfire Mortar</small>
            </button>
            <button class="btn-brass" id="btn-nav-workshop">
              <span class="btn-title-row">${HERALDIC_ICONS.anvil} 3D SIEGE WORKSHOP</span>
              <small>6 Specialized Launchers • 9 Active Payloads • Upgrades & Perks</small>
            </button>
            <button class="btn-brass" id="btn-nav-architect">
              <span class="btn-title-row">${HERALDIC_ICONS.castle} CASTLE ARCHITECT SANDBOX</span>
              <small>3D Snap-Grid Builder • Undo, Test Siege & Share Codes</small>
            </button>
            <button class="btn-brass" id="btn-nav-duel">
              <span class="btn-title-row">${HERALDIC_ICONS.swords} 1v1 SIEGE DUEL</span>
              <small>${FEATURES.onlineDuel ? 'Local Pass-and-Play & Online Room-Code Crown Vault PvP' : 'Local Pass-and-Play Crown Vault Duel'}</small>
            </button>
          </div>

          <div class="title-footer-row">
            <button class="btn-ghost btn-sm" id="btn-title-quickplay">${HERALDIC_ICONS.bolt} Quick Siege (Op 1)</button>
            <button class="btn-ghost btn-sm" id="btn-title-howto">? How to Play</button>
            <button class="btn-ghost btn-sm" id="btn-title-achievements">&#9733; Achievements</button>
            <button class="btn-ghost btn-sm" id="btn-title-settings">${HERALDIC_ICONS.gear} Settings</button>
            <button class="btn-ghost btn-sm" id="btn-title-mute">
              ${this.callbacks.isMuted?.() ? `${HERALDIC_ICONS.speakerOff} Sound OFF` : `${HERALDIC_ICONS.speakerOn} Sound ON`}
            </button>
          </div>
        </div>

        <div class="title-controls-callout">
          <h4>COMMANDER’S FIELD MANUAL</h4>
          <ul>
            <li><strong>Drag Aim &amp; Charge:</strong> Hold <code>Left-Click</code> and drag to aim (<code>Shift</code> = fine) — Tap to fire, or hold still to charge Power!</li>
            <li><strong>Mid-Air Ordnance:</strong> Press <code>Click</code> or <code>Spacebar</code> airborne for Fireball Supernova, Flash-Freeze, Rocket-Ram, or 5-Ton Anvil!</li>
            <li><strong>Royal Fury War-Powers:</strong> Smash masonry to charge Fury & unleash <code>[Z] Fire Arrows</code>, <code>[V] Earthquake</code>, or <code>[B] Meteor Rain</code>!</li>
            <li><strong>360° War-Table Camera:</strong> <code>Scroll</code> zooms full diorama, <code>Right-Drag</code> orbits, <code>C / F / M / Shift</code> tactical views.</li>
          </ul>
        </div>
      </div>
    `;

    document.getElementById('btn-nav-campaign')?.addEventListener('click', () => this.callbacks.onNavigate('campaign'));
    document.getElementById('btn-nav-workshop')?.addEventListener('click', () => this.callbacks.onNavigate('workshop'));
    document.getElementById('btn-nav-architect')?.addEventListener('click', () => this.callbacks.onNavigate('architect'));
    document.getElementById('btn-nav-duel')?.addEventListener('click', () => this.callbacks.onNavigate('duel'));
    document.getElementById('btn-title-quickplay')?.addEventListener('click', () => this.callbacks.onQuickPlay());
    document.getElementById('btn-title-settings')?.addEventListener('click', () => this.callbacks.onOpenSettings?.());
    document.getElementById('btn-title-howto')?.addEventListener('click', () => this.openHowToPlay());
    document.getElementById('btn-title-achievements')?.addEventListener('click', () => this.callbacks.onOpenAchievements?.());
    document.getElementById('btn-title-mute')?.addEventListener('click', () => {
      this.callbacks.onToggleMute?.();
      this.renderTitleScreen(profile);
    });
  }

  renderWorkshopScreen(profile) {
    this.hideAllScreens();
    this.screenLayer.classList.remove('hidden');

    const enginesHtml = Object.values(SIEGE_ENGINES)
      .map((eng) => {
        const owned = profile.unlockedEngines.includes(eng.id);
        const equipped = profile.selectedEngine === eng.id;
        const canAfford = owned || profile.crownGold >= eng.unlockCost;
        return `
          <div class="ws-item-card ${equipped ? 'equipped' : ''} ${!canAfford ? 'unaffordable' : ''}" data-card-engine="${eng.id}">
            <div class="ws-item-head">
              <strong>${eng.name}</strong>
              <span class="ws-tag ${!canAfford ? 'cost-short' : ''}">${equipped ? 'EQUIPPED' : owned ? 'OWNED' : `Op ${eng.campaignUnlockOp} / ${eng.unlockCost}g`}</span>
            </div>
            <div class="ws-trait-badge">✦ ${eng.passiveName}: ${eng.passiveDesc}</div>
            <button class="btn-brass btn-xs ws-engine-btn" data-engine="${eng.id}" ${!canAfford ? 'disabled' : ''}>
              ${equipped ? '✓ Active Chassis' : owned ? 'Equip Chassis' : `Unlock (${eng.unlockCost} Gold)`}
            </button>
          </div>
        `;
      })
      .join('');

    const payloadsHtml = Object.values(PAYLOAD_TYPES)
      .map((p) => {
        const owned = profile.unlockedPayloads.includes(p.id);
        const previewing = this.workshopPreviewPayload === p.id;
        const canAfford = owned || profile.crownGold >= p.unlockCost;
        return `
          <div class="ws-item-card ${previewing ? 'equipped' : ''}" data-preview-card="${p.id}">
            <div class="ws-item-head">
              <strong>${p.name}</strong>
              <span class="ws-tag ${!canAfford ? 'cost-short' : ''}">${owned ? 'UNLOCKED' : `${p.unlockCost} Gold`}</span>
            </div>
            <p class="ability-line">${HERALDIC_ICONS.bolt} <em>${p.abilityName}:</em> ${p.abilityHint}</p>
            <div class="ws-btn-row">
              <button class="btn-ghost btn-xs ws-preview-btn" data-payload="${p.id}">Inspect 3D</button>
              ${
                owned
                  ? '<span class="owned-check">✓ In Armory</span>'
                  : `<button class="btn-brass btn-xs ws-payload-buy" data-payload="${p.id}" ${!canAfford ? 'disabled' : ''}>Unlock (${p.unlockCost}g)</button>`
              }
            </div>
          </div>
        `;
      })
      .join('');

    const upgradesHtml = Object.values(WORKSHOP_UPGRADES)
      .map((u) => {
        const lvl = profile.upgrades[u.id] || 0;
        const maxed = lvl >= u.maxLevel;
        const cost = getUpgradeCost(u.id, lvl);
        const canAfford = !maxed && profile.crownGold >= cost;
        return `
          <div class="ws-upgrade-row">
            <div>
              <strong>${u.name}</strong> <span class="rank-pips">Rank ${lvl}/${u.maxLevel}</span>
              <div class="ws-sub">${u.description}</div>
            </div>
            <button class="btn-brass btn-xs ws-upgrade-btn" data-upgrade="${u.id}" ${maxed || !canAfford ? 'disabled' : ''}>
              ${maxed ? 'MAXED' : `Forge (${cost}g)`}
            </button>
          </div>
        `;
      })
      .join('');

    const perksHtml = Object.values(SIEGE_PERKS)
      .map((pk) => {
        const owned = profile.unlockedPerks.includes(pk.id);
        const equipped = profile.equippedPerks.includes(pk.id);
        const canAfford = owned || profile.crownGold >= pk.cost;
        return `
          <div class="ws-upgrade-row ${equipped ? 'perk-active' : ''}">
            <div>
              <strong>${pk.name}</strong>
              <div class="ws-sub">${pk.description}</div>
            </div>
            <button class="btn-brass btn-xs ws-perk-btn" data-perk="${pk.id}" ${!canAfford ? 'disabled' : ''}>
              ${!owned ? `Buy (${pk.cost}g)` : equipped ? '✓ Equipped' : 'Equip Perk'}
            </button>
          </div>
        `;
      })
      .join('');

    this.screenLayer.innerHTML = `
      <div class="workshop-layout">
        <header class="campaign-topbar">
          <div class="topbar-left">
            <button class="btn-brass btn-sm" id="btn-ws-back">← Main Hall</button>
            <div class="campaign-heading">
              <h2>ROYAL SIEGE WORKSHOP & 3D TURNTABLE ARMORY</h2>
              <span>Left-Drag or Right-Drag center viewport to spin your Siege Engine</span>
            </div>
          </div>
          <div class="topbar-right">
            <div class="gold-pill">${HERALDIC_ICONS.crown} <strong id="ws-gold-count">${profile.crownGold}</strong> Crown Gold</div>
            <button class="btn-primary-siege btn-sm" id="btn-ws-to-campaign">${HERALDIC_ICONS.map} To Conquest Map →</button>
          </div>
        </header>

        <div class="workshop-columns">
          <section class="ws-panel">
            <h3>1. Siege Engine Chassis</h3>
            <div class="ws-scroll">${enginesHtml}</div>
            <h3 style="margin-top:12px;">2. Engineering Upgrades</h3>
            <div class="ws-scroll">${upgradesHtml}</div>
          </section>

          <div class="ws-turntable-viewport-spacer">
            <div class="turntable-caption">
              <strong>${SIEGE_ENGINES[profile.selectedEngine]?.name}</strong>
              <span> • Ordnance: ${PAYLOAD_TYPES[this.workshopPreviewPayload]?.name}</span>
            </div>
          </div>

          <section class="ws-panel">
            <h3>3. Siege Ordnance Payloads</h3>
            <div class="ws-scroll ws-scroll-payloads">${payloadsHtml}</div>
            <h3 style="margin-top:12px;">4. Royal Siege Perks (${profile.equippedPerks.length}/2)</h3>
            <div class="ws-scroll">${perksHtml}</div>
          </section>
        </div>
      </div>
    `;

    document.getElementById('btn-ws-back')?.addEventListener('click', () => this.callbacks.onNavigate('title'));
    document.getElementById('btn-ws-to-campaign')?.addEventListener('click', () => this.callbacks.onNavigate('campaign'));

    this.screenLayer.querySelectorAll('.ws-engine-btn').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        this.callbacks.onWorkshopAction('engine', btn.dataset.engine, this.workshopPreviewPayload);
      });
    });

    this.screenLayer.querySelectorAll('[data-preview-card]').forEach((card) => {
      card.addEventListener('click', () => {
        this.workshopPreviewPayload = card.dataset.previewCard;
        this.callbacks.onWorkshopPreview(profile.selectedEngine, this.workshopPreviewPayload);
        this.renderWorkshopScreen(profile);
      });
    });

    this.screenLayer.querySelectorAll('.ws-preview-btn').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        this.workshopPreviewPayload = btn.dataset.payload;
        this.callbacks.onWorkshopPreview(profile.selectedEngine, this.workshopPreviewPayload);
        this.renderWorkshopScreen(profile);
      });
    });

    this.screenLayer.querySelectorAll('.ws-payload-buy').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        this.workshopPreviewPayload = btn.dataset.payload;
        this.callbacks.onWorkshopAction('payload', btn.dataset.payload, this.workshopPreviewPayload);
      });
    });

    this.screenLayer.querySelectorAll('.ws-upgrade-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.callbacks.onWorkshopAction('upgrade', btn.dataset.upgrade, this.workshopPreviewPayload);
      });
    });

    this.screenLayer.querySelectorAll('.ws-perk-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.callbacks.onWorkshopAction('perk', btn.dataset.perk, this.workshopPreviewPayload);
      });
    });
  }

  renderArchitectOverlay(editor) {
    this.hideAllScreens();
    this.screenLayer.classList.remove('hidden');
    this.screenLayer.classList.add('pointer-pass');

    const toolsHtml = ARCHITECT_PALETTE.map(
      (t, i) => (t.id === 'alchemist_barrel' && !barrelsEnabled()) ? '' : `
        <button class="arch-tool-btn ${editor.selectedToolIndex === i && !editor.deleteMode ? 'active' : ''}" data-tool-idx="${i}">
          <span class="arch-icon-wrap">${HERALDIC_ICONS[t.icon] || HERALDIC_ICONS.pillar}</span>
          <strong>${t.label}</strong>
        </button>
      `
    ).join('');

    this.screenLayer.innerHTML = `
      <div class="architect-hud">
        <header class="campaign-topbar pointer-auto">
          <div class="topbar-left">
            <button class="btn-brass btn-sm" id="btn-arch-back">← Exit</button>
            <input type="text" id="arch-castle-name" class="arch-name-input" value="${editor.castleName}" maxlength="32" />
            <select id="arch-biome-select" class="arch-select">
              <option value="greenwood" ${editor.biome === 'greenwood' ? 'selected' : ''}>Greenwood Frontier</option>
              <option value="stormcoast" ${editor.biome === 'stormcoast' ? 'selected' : ''}>Stormcoast Harbor</option>
              <option value="frostpeak" ${editor.biome === 'frostpeak' ? 'selected' : ''}>Frostpeak Citadel</option>
              <option value="ironcrown" ${editor.biome === 'ironcrown' ? 'selected' : ''}>Ironcrown Caldera</option>
            </select>
          </div>
          <div class="topbar-right">
            <button class="btn-ghost btn-sm" id="btn-arch-undo" ${editor.undoStack.length === 0 ? 'disabled' : ''} title="Undo [Ctrl+Z]">↶ Undo</button>
            <button class="btn-ghost btn-sm" id="btn-arch-rotate">↻ Rotate (${Math.round((editor.rotY * 180) / Math.PI)}°) [R]</button>
            <button class="btn-ghost btn-sm ${editor.deleteMode ? 'danger-active' : ''}" id="btn-arch-delete">
              ${editor.deleteMode ? '✕ Delete Mode ON' : '✕ Delete Piece'}
            </button>
            <button class="btn-ghost btn-sm" id="btn-arch-clear">
              ${this.clearConfirmArmed ? 'Confirm Clear?' : 'Clear All'}
            </button>
            <button class="btn-ghost btn-sm" id="btn-arch-reset">Starter Keep</button>
            <button class="btn-brass btn-sm" id="btn-arch-share">Share / Import</button>
            <button class="btn-primary-siege btn-sm" id="btn-arch-test-siege">${HERALDIC_ICONS.bolt} TEST SIEGE!</button>
          </div>
        </header>

        <div class="architect-palette-bar pointer-auto">
          <div class="arch-hint">
            Pieces: <strong>${editor.blocks.length + editor.entities.length}</strong> • Left-Click Fortress Grid to snap-stack • Ctrl+Z Undo • Right-Drag Orbit • Scroll Zoom
          </div>
          <div class="arch-tools-strip">${toolsHtml}</div>
        </div>
      </div>
    `;

    document.getElementById('btn-arch-back')?.addEventListener('click', () => {
      this.screenLayer.classList.remove('pointer-pass');
      this.callbacks.onNavigate('title');
    });
    document.getElementById('arch-castle-name')?.addEventListener('input', (e) => {
      editor.castleName = e.target.value;
    });
    document.getElementById('arch-biome-select')?.addEventListener('change', (e) => {
      editor.biome = e.target.value;
      this.callbacks.onArchitectRefresh();
    });
    document.getElementById('btn-arch-undo')?.addEventListener('click', () => {
      if (editor.undo()) this.callbacks.onArchitectRefresh();
    });
    document.getElementById('btn-arch-rotate')?.addEventListener('click', () => {
      editor.rotateTool();
      this.renderArchitectOverlay(editor);
    });
    document.getElementById('btn-arch-delete')?.addEventListener('click', () => {
      editor.deleteMode = !editor.deleteMode;
      this.renderArchitectOverlay(editor);
    });
    document.getElementById('btn-arch-clear')?.addEventListener('click', () => {
      if (!this.clearConfirmArmed) {
        this.clearConfirmArmed = true;
        this.renderArchitectOverlay(editor);
        setTimeout(() => {
          this.clearConfirmArmed = false;
        }, 3000);
        return;
      }
      this.clearConfirmArmed = false;
      editor.clearAll();
      this.callbacks.onArchitectRefresh();
    });
    document.getElementById('btn-arch-reset')?.addEventListener('click', () => {
      editor.loadStarterTemplate(true);
      this.callbacks.onArchitectRefresh();
    });
    document.getElementById('btn-arch-share')?.addEventListener('click', () => {
      this.openShareCodeModal(editor);
    });
    document.getElementById('btn-arch-test-siege')?.addEventListener('click', () => {
      this.screenLayer.classList.remove('pointer-pass');
      this.callbacks.onArchitectTestSiege();
    });

    this.screenLayer.querySelectorAll('.arch-tool-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        editor.deleteMode = false;
        editor.selectedToolIndex = Number(btn.dataset.toolIdx);
        this.renderArchitectOverlay(editor);
      });
    });
  }

  openShareCodeModal(editor) {
    const code = editor.exportShareCode();
    this.modalLayer.dataset.kind = 'share';
    this.modalLayer.classList.remove('hidden');
    this.modalLayer.innerHTML = `
      <div class="siege-modal-card">
        <h3>CASTLE ARCHITECT SHARE CODE</h3>
        <p>Copy your compact fortress code below, or paste a <code>KC1:...</code> code to import a custom 3D stronghold!</p>
        <textarea id="share-code-textarea" class="share-textarea" rows="4">${code}</textarea>
        <div id="share-code-msg" class="share-status-msg"></div>
        <div class="modal-btn-row">
          <button class="btn-brass btn-sm" id="btn-copy-share">Copy Code</button>
          <button class="btn-primary-siege btn-sm" id="btn-import-share">Import Castle Code</button>
          <button class="btn-ghost btn-sm" id="btn-close-share">Close</button>
        </div>
      </div>
    `;
    document.getElementById('btn-copy-share')?.addEventListener('click', () => {
      const ta = document.getElementById('share-code-textarea');
      navigator.clipboard?.writeText(ta.value).catch(() => {});
      document.getElementById('share-code-msg').textContent = '✓ Share code copied to clipboard!';
      this.callbacks.onShareCodeCopied?.();
    });
    document.getElementById('btn-import-share')?.addEventListener('click', () => {
      try {
        const val = document.getElementById('share-code-textarea').value;
        editor.importShareCode(val);
        this.modalLayer.classList.add('hidden');
        this.callbacks.onArchitectRefresh();
      } catch (err) {
        document.getElementById('share-code-msg').textContent = 'Invalid share code: ' + err.message;
      }
    });
    document.getElementById('btn-close-share')?.addEventListener('click', () => {
      this.modalLayer.classList.add('hidden');
    });
  }

  /**
   * Illustrated How-to-Play card (title screen). Desktop + touch controls side by side.
   */
  openHowToPlay(onClose = null) {
    this.modalLayer.dataset.kind = 'howto';
    this.modalLayer.classList.remove('hidden');
    this.modalLayer.innerHTML = `
      <div class="siege-modal-card howto-card" role="dialog" aria-label="How to play">
        <div class="studio-crest">FIELD MANUAL</div>
        <h3>HOW TO CRUSH A KEEP</h3>
        <ol class="howto-steps">
          <li><span class="howto-num">1</span><div><strong>Aim</strong> — point at any block, guard or patch of sky over the castle. The launcher solves the arc for you; the short glowing guide shows the first moments of flight.</div></li>
          <li><span class="howto-num">2</span><div><strong>Fire</strong> — <em>tap</em> to fire at the shown power, or <em>hold</em> to charge (power sweeps up and down — release at the peak). Right-click or Esc cancels a charge.</div></li>
          <li><span class="howto-num">3</span><div><strong>Activate</strong> — while the shot is airborne, click / Space (or the ⚡ button on touch) to split, dive, freeze or drop the anvil.</div></li>
          <li><span class="howto-num">4</span><div><strong>Break the keystones</strong> — ★ pillars hold towers up. Knock them out and the whole structure dominoes. Chain hits fast to build a <strong>Combo</strong>.</div></li>
          <li><span class="howto-num">5</span><div><strong>Win</strong> — defeat every target (guards, captains, banners, the King) before your quiver runs dry. Unused shots pay bonus gold.</div></li>
        </ol>
        <div class="howto-cols">
          <div><h4>Mouse &amp; Keys</h4><p>Right-drag orbit • Wheel zoom • WASD pan • Q/E rotate • C/F/M views • Shift spyglass • 1–6 pick ammo • Z/V/B war powers • Esc pause • G fullscreen • N sound</p></div>
          <div><h4>Touch</h4><p>Drag on the battlefield to aim, tap or press FIRE to shoot • Long-press to charge • Two fingers: pinch zoom &amp; twist/drag to orbit • ⚡ button for abilities</p></div>
        </div>
        <div class="modal-btn-row"><button class="btn-primary-siege btn-sm" id="btn-howto-close">Got it</button></div>
      </div>`;
    document.getElementById('btn-howto-close')?.addEventListener('click', () => {
      this.modalLayer.classList.add('hidden');
      this.modalLayer.dataset.kind = '';
      onClose?.();
    });
  }

  isPauseOpen() {
    const kind = this.modalLayer.dataset.kind;
    return !this.modalLayer.classList.contains('hidden') && (kind === 'pause' || kind === 'settings');
  }

  /** Re-sync the HUD sound / fullscreen buttons (called on mutechange, fullscreenchange and after a HUD render). */
  refreshSystemButtons() {
    const muted = Boolean(this.callbacks.isMuted?.());
    const snd = document.getElementById('btn-battle-sound');
    if (snd) {
      snd.innerHTML = muted ? HERALDIC_ICONS.speakerOff : HERALDIC_ICONS.speakerOn;
      snd.title = muted ? 'Sound is OFF - click to turn on [N]' : 'Sound is ON - click to mute [N]';
      snd.setAttribute('aria-pressed', muted ? 'true' : 'false');
      snd.classList.toggle('active-toggle', muted);
    }
    const supported = this.callbacks.fullscreenSupported?.() !== false;
    const fs = document.getElementById('btn-battle-fs');
    if (fs) {
      fs.classList.toggle('hidden', !supported);
      fs.title = this.callbacks.isFullscreen?.() ? 'Exit fullscreen [G]' : 'Fullscreen [G]';
    }
  }

  openPauseModal(profile, isOnlineDuel = false) {
    this.modalLayer.dataset.kind = 'pause';
    this.modalLayer.classList.remove('hidden');
    const st = profile.settings || {};
    const K = (a) => `<code>${keyLabel(st.bindings?.[a] || DEFAULT_BINDINGS[a])}</code>`;
    const muted = Boolean(this.callbacks.isMuted?.());
    const fsOk = this.callbacks.fullscreenSupported?.() !== false;
    const vol = (key, label) => `
      <label class="vol-row">
        <span>${label}</span>
        <input type="range" min="0" max="100" step="5" value="${Math.round((typeof st[key] === 'number' ? st[key] : 1) * 100)}" data-pause-vol="${key}" aria-label="${label} volume" />
        <strong>${Math.round((typeof st[key] === 'number' ? st[key] : 1) * 100)}%</strong>
      </label>`;
    this.modalLayer.innerHTML = `
      <div class="siege-modal-card pause-card" role="dialog" aria-label="Paused" style="max-width:560px;">
        <div class="studio-crest">COMMANDER’S WAR TENT</div>
        <h3>PAUSED</h3>
        <div class="pause-controls-grid">
          <div><strong>Aim:</strong> hold <code>Left-Click</code> and drag on the battlefield (finger on touch) • <code>Shift</code> = fine • ${K('aimLeft')}${K('aimRight')}${K('aimUp')}${K('aimDown')} nudge</div>
          <div><strong>Fire:</strong> tap <code>Click</code> / ${K('fire')} / FIRE • hold still to charge • <code>Right-Click</code> or <code>Esc</code> cancels</div>
          <div><strong>Power:</strong> ${K('powerDown')} / ${K('powerUp')} • <code>Wheel</code> while aiming • power bar</div>
          <div><strong>Mid-air ability:</strong> <code>Click</code> or ${K('ability')} while airborne (⚡ button on touch)</div>
          <div><strong>Ammo &amp; powers:</strong> <code>1</code>–<code>6</code> pick ammo • <code>Z</code> <code>V</code> <code>B</code> war powers</div>
          <div><strong>Camera:</strong> <code>Right-Drag</code> orbit • <code>Wheel</code> zoom • <code>WASD</code> pan • ${K('camSiege')} ${K('camKeep')} ${K('camMap')} views • <code>P</code> impact cam • <code>Shift</code> spyglass</div>
          <div><strong>Game:</strong> <code>Esc</code> pause • ${K('fullscreen')} fullscreen • ${K('mute')} sound on/off</div>
        </div>
        <div class="pause-sound-block">
          <div class="pause-audio-row">
            <button class="btn-brass btn-sm ${muted ? 'danger-active' : ''}" id="btn-pause-sound">${muted ? `${HERALDIC_ICONS.speakerOff} Sound OFF` : `${HERALDIC_ICONS.speakerOn} Sound ON`}</button>
            <button class="btn-brass btn-sm" id="btn-pause-sfx">${profile.audioMuted ? 'SFX: Muted' : 'SFX: Active'}</button>
            <button class="btn-brass btn-sm" id="btn-pause-music">${profile.musicMuted ? 'Music: Muted' : 'Music: Active'}</button>
          </div>
          ${vol('masterVolume', 'Master')}
          ${vol('sfxVolume', 'Effects')}
          ${vol('musicVolume', 'Music')}
        </div>
        <div class="modal-btn-row pause-btn-row">
          <button class="btn-ghost btn-sm" id="btn-pause-menu">Main Menu</button>
          <button class="btn-ghost btn-sm" id="btn-pause-exit">${this.callbacks.exitLabel?.() || 'Back to Map'}</button>
          ${fsOk ? `<button class="btn-brass btn-sm" id="btn-pause-fs">⛶ ${this.callbacks.isFullscreen?.() ? 'Exit Fullscreen' : 'Fullscreen'}</button>` : ''}
          <button class="btn-brass btn-sm" id="btn-pause-howto">? How to Play</button>
          <button class="btn-brass btn-sm" id="btn-pause-settings">${HERALDIC_ICONS.gear} Settings</button>
          ${!isOnlineDuel ? `<button class="btn-brass btn-sm" id="btn-pause-retry">↻ Restart Level</button>` : ''}
          <button class="btn-primary-siege btn-sm" id="btn-pause-resume">Resume [Esc]</button>
        </div>
      </div>
    `;
    const again = () => this.openPauseModal(profile, isOnlineDuel);
    document.getElementById('btn-pause-resume')?.addEventListener('click', () => {
      this.modalLayer.classList.add('hidden');
    });
    document.getElementById('btn-pause-sound')?.addEventListener('click', () => {
      this.callbacks.onToggleMute?.();
      again();
    });
    document.getElementById('btn-pause-sfx')?.addEventListener('click', () => {
      this.callbacks.onToggleAudio();
      again();
    });
    document.getElementById('btn-pause-music')?.addEventListener('click', () => {
      this.callbacks.onToggleMusic();
      again();
    });
    this.modalLayer.querySelectorAll('[data-pause-vol]').forEach((el) =>
      el.addEventListener('input', () => {
        this.callbacks.onSetVolume?.(el.dataset.pauseVol, Number(el.value) / 100);
        el.nextElementSibling.textContent = `${el.value}%`;
      })
    );
    document.getElementById('btn-pause-fs')?.addEventListener('click', () => {
      this.callbacks.onToggleFullscreen?.();
      setTimeout(() => this.modalLayer.dataset.kind === 'pause' && !this.modalLayer.classList.contains('hidden') && again(), 300);
    });
    document.getElementById('btn-pause-howto')?.addEventListener('click', () => {
      this.openHowToPlay(() => this.openPauseModal(profile, isOnlineDuel), profile);
    });
    document.getElementById('btn-pause-settings')?.addEventListener('click', () => {
      this.callbacks.onOpenSettings?.(again);
    });
    document.getElementById('btn-pause-retry')?.addEventListener('click', () => {
      this.modalLayer.classList.add('hidden');
      this.callbacks.onRetryBattle();
    });
    document.getElementById('btn-pause-exit')?.addEventListener('click', () => {
      this.modalLayer.classList.add('hidden');
      this.callbacks.onExitBattle();
    });
    document.getElementById('btn-pause-menu')?.addEventListener('click', () => {
      this.modalLayer.classList.add('hidden');
      this.callbacks.onNavigate('title');
    });
  }

  renderDuelLobby(statusText = '') {
    this.hideAllScreens();
    this.screenLayer.classList.remove('hidden');

    this.screenLayer.innerHTML = `
      <div class="duel-lobby-layout">
        <div class="siege-modal-card duel-card">
          <div class="studio-crest">${HERALDIC_ICONS.swords} 1v1 CROWN VAULT DEMOLITION</div>
          <h2>SIEGE DUEL ARENA</h2>
          <p>
            Two rival Commanders bombard Twin Identical Citadels! Heavy payloads trigger tactical turn cooldowns —
            shatter your rival’s <strong>Crown Vault Core</strong> first to claim victory!
          </p>

          <div class="duel-mode-boxes">
            <div class="duel-box">
              <h3>${HERALDIC_ICONS.swords} Local Pass-and-Play 1v1</h3>
              <p>Alternate volleys on one war-table between Commander Vanguard & Commander Ironclad.</p>
              <button class="btn-primary-siege" id="btn-start-pass-duel">Start Pass-and-Play Duel</button>
            </div>

            ${FEATURES.onlineDuel ? `            <div class="duel-box">
              <h3>${HERALDIC_ICONS.crown} Online Room-Code Duel</h3>
              <input type="text" id="duel-player-name" class="arch-name-input" value="Commander Ironhand" placeholder="Your Commander Name" />
              <div class="duel-room-row">
                <button class="btn-brass btn-sm" id="btn-create-duel-room">Create Room Code</button>
                <input type="text" id="duel-room-code-input" class="room-code-input" placeholder="CODE" maxlength="6" />
                <button class="btn-brass btn-sm" id="btn-join-duel-room">Join Room</button>
              </div>
              <div class="duel-status-banner" id="duel-status-banner">${statusText}</div>
            </div>
` : ''}
          </div>

          <button class="btn-ghost btn-sm" id="btn-duel-back" style="margin-top:14px;">← Back to Main Hall</button>
        </div>
      </div>
    `;

    document.getElementById('btn-duel-back')?.addEventListener('click', () => this.callbacks.onNavigate('title'));
    document.getElementById('btn-start-pass-duel')?.addEventListener('click', () => this.callbacks.onStartPassAndPlayDuel());
    document.getElementById('btn-create-duel-room')?.addEventListener('click', () => {
      const name = document.getElementById('duel-player-name').value || 'Commander I';
      this.callbacks.onOnlineDuelRoom('create', '', name);
    });
    document.getElementById('btn-join-duel-room')?.addEventListener('click', () => {
      const name = document.getElementById('duel-player-name').value || 'Commander II';
      const code = document.getElementById('duel-room-code-input').value || '';
      this.callbacks.onOnlineDuelRoom('join', code, name);
    });
  }

  showBattleHUD(initialState) {
    this.hideAllScreens();
    this.hudLayer.classList.remove('hidden');

    this.hudLayer.innerHTML = `
      <div class="battle-topbar">
        <div class="battle-left-group">
          <button class="btn-brass btn-xs" id="btn-battle-exit" title="Return to Map">← Exit</button>
          <button class="btn-ghost btn-xs" id="btn-battle-pause" title="Pause menu: resume, restart, settings, help [Esc]" aria-label="Pause menu"><svg class="h-icon" viewBox="0 0 24 24" fill="currentColor"><rect x="6" y="4" width="4" height="16" rx="1"/><rect x="14" y="4" width="4" height="16" rx="1"/></svg></button>
          ${!initialState.isOnlineDuel ? `<button class="btn-ghost btn-xs" id="btn-battle-retry" title="Restart this level">↻ Retry</button>` : ''}
          <button class="btn-ghost btn-xs" id="btn-battle-sound" aria-label="Sound on or off"></button>
          <button class="btn-ghost btn-xs" id="btn-battle-fs" aria-label="Fullscreen"><svg class="h-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M3 8V3h5M16 3h5v5M21 16v5h-5M8 21H3v-5"/></svg></button>
          <div class="battle-title-pill">
            <strong id="hud-stage-name">${initialState.stageName}</strong>
            <span id="hud-mode-badge">${initialState.modeBadge}</span>
          </div>
        </div>

        <div class="battle-center-stats">
          <div class="stat-chip">Targets: <strong id="hud-objectives">0/0</strong></div>
          <div class="stat-chip">Destruction: <strong id="hud-destruction">0%</strong></div>
          <div class="stat-chip">Score: <strong id="hud-score">0</strong></div>
          <div class="stat-chip" id="hud-shots-chip" style="white-space:nowrap">Shots: <strong id="hud-shots">0 / 0</strong></div>
          <div class="stat-chip gold-text">${HERALDIC_ICONS.crown} <strong id="hud-gold">0</strong></div>
          <div class="stat-chip" id="hud-stars-chip" title="Total campaign stars (best per op)">&#9733; <strong id="hud-stars">0</strong>/60</div>
          <div class="stat-chip wind-chip" id="hud-wind"></div>
        </div>

        <div class="battle-right-cam-group">
          <button class="btn-ghost btn-xs" id="btn-cam-siege" title="Snap behind Siege Engine [C]">[C] Siege</button>
          <button class="btn-ghost btn-xs" id="btn-cam-fort" title="Frame Fortress [F]">[F] Keep</button>
          <button class="btn-ghost btn-xs" id="btn-cam-map" title="Full War-Table Overview [M]">[M] Full Map</button>
          <button class="btn-ghost btn-xs" id="btn-cam-pip" title="Toggle Picture-in-Picture Impact Cam [P]">[P] PiP Cam</button>
          <button class="btn-ghost btn-xs" id="btn-hud-xray" title="Structural Weakpoint Pulse [X]">[X] Weakpoints</button>
        </div>
      </div>

      <div class="hud-top-banners">
        <div class="duel-turn-banner hidden" id="hud-duel-banner"></div>
        <div class="tutorial-hint hidden" id="hud-tutorial" role="status" aria-live="polite"></div>
        <div class="midflight-ability-banner hidden" id="hud-ability-banner">
          ${HERALDIC_ICONS.bolt} PRESS <strong>CLICK</strong> OR <strong>SPACEBAR</strong> — <span id="hud-ability-name">ACTIVATE ABILITY!</span>
        </div>
      </div>

      <div class="combo-meter hidden" id="hud-combo" aria-live="polite">
        <div class="combo-count"><strong id="hud-combo-count">x0</strong><span id="hud-combo-label">COMBO</span></div>
        <div class="combo-bar"><div class="combo-fill" id="hud-combo-fill"></div></div>
      </div>
      <div class="kill-cam-banner hidden" id="hud-killcam"></div>

      <button class="touch-ability-btn" id="btn-touch-ability" aria-label="Activate payload ability or fast-forward">⚡</button>

      <div class="battle-bottom-bar">
        <div class="battle-arsenal-stack">
          <div class="war-powers-bar" id="hud-war-powers-bar">
            <div class="fury-gauge-pill">
              <span>ROYAL FURY</span>
              <div class="fury-bar-outer"><div class="fury-bar-inner" id="hud-fury-fill" style="width:32%"></div></div>
              <strong id="hud-fury-pct">32%</strong>
            </div>
            <div class="war-powers-btns" id="hud-war-powers-btns"></div>
          </div>
          <div class="quiver-rack" id="hud-quiver-rack"></div>
        </div>

        <div class="aim-telemetry-card">
          <div class="aim-header-row">
            <select id="hud-launcher-switcher" class="hud-launcher-select" title="Hot-swap unlocked Specialized Siege Launcher"></select>
            <span id="hud-aim-status" class="aim-status-ready">DRAG TO AIM • TAP TO FIRE</span>
          </div>
          <div class="hud-passive-line" id="hud-passive-line">✦ Counterweight Loft</div>
          <div class="power-control-row">
            <div class="tension-meter-track" id="hud-tension-track" title="Click or drag to set Charge Power (or Scroll Wheel while aiming)">
              <div class="tension-meter-fill" id="hud-tension-fill" style="width:76%"></div>
            </div>
            <button class="btn-primary-siege btn-xs" id="btn-hud-fire" title="Launch with current dialed Yaw, Pitch & Power [Enter]">FIRE</button>
          </div>
          <div class="aim-nudge-pad" id="hud-nudge-pad" aria-label="Fine aim">
            <button class="btn-xs aim-nudge" data-ny="-1" data-np="0" title="Aim left (fine)">&#9664;</button>
            <button class="btn-xs aim-nudge" data-ny="0" data-np="1" title="Aim up (fine)">&#9650;</button>
            <button class="btn-xs aim-nudge" data-ny="0" data-np="-1" title="Aim down (fine)">&#9660;</button>
            <button class="btn-xs aim-nudge" data-ny="1" data-np="0" title="Aim right (fine)">&#9654;</button>
          </div>
          <div class="aim-numbers-row">
            <span>Power: <strong id="hud-power-val">76%</strong></span>
            <span>Elevation: <strong id="hud-pitch-val">34°</strong></span>
            <span>Azimuth: <strong id="hud-yaw-val">0°</strong></span>
          </div>
        </div>
      </div>
    `;

    document.getElementById('btn-battle-exit')?.addEventListener('click', () => this.callbacks.onExitBattle());
    document.getElementById('btn-battle-pause')?.addEventListener('click', () => this.callbacks.onOpenPause());
    document.getElementById('btn-battle-sound')?.addEventListener('click', () => {
      this.callbacks.onToggleMute?.();
      this.refreshSystemButtons();
    });
    document.getElementById('btn-battle-fs')?.addEventListener('click', () => this.callbacks.onToggleFullscreen?.());
    this.refreshSystemButtons();
    document.getElementById('btn-battle-retry')?.addEventListener('click', () => this.callbacks.onRetryBattle());
    document.getElementById('btn-cam-siege')?.addEventListener('click', () => this.callbacks.onCameraAction('siege'));
    document.getElementById('btn-cam-fort')?.addEventListener('click', () => this.callbacks.onCameraAction('fortress'));
    document.getElementById('btn-cam-map')?.addEventListener('click', () => this.callbacks.onCameraAction('overview'));
    document.getElementById('btn-cam-pip')?.addEventListener('click', () => this.callbacks.onCameraAction('pip'));
    document.getElementById('btn-hud-xray')?.addEventListener('click', () => this.callbacks.onToggleXRay());
    document.getElementById('btn-hud-fire')?.addEventListener('click', () => this.callbacks.onFireButton());
    document.querySelectorAll('#hud-nudge-pad .aim-nudge').forEach((b) => {
      b.addEventListener('click', () => this.callbacks.onAimNudge?.(Number(b.dataset.ny) * 0.5, Number(b.dataset.np) * 0.5));
    });
    const touchAb = document.getElementById('btn-touch-ability');
    touchAb?.addEventListener('pointerdown', (ev) => {
      ev.preventDefault();
      ev.stopPropagation();
      this.callbacks.onTouchAbility?.();
    });
    document.getElementById('hud-launcher-switcher')?.addEventListener('change', (e) => {
      this.callbacks.onHotSwapLauncher?.(e.target.value);
    });

    // Direct interactive Power Tension Bar click/drag
    const track = document.getElementById('hud-tension-track');
    if (track) {
      const setFromEvent = (ev) => {
        const rect = track.getBoundingClientRect();
        const frac = (ev.clientX - rect.left) / Math.max(1, rect.width);
        this.callbacks.onSetTension?.(Math.max(0.25, Math.min(1.0, frac)));
      };
      // One shared window-level drag handler (registered once in the constructor) instead of
      // stacking new window listeners every time the battle HUD is rebuilt (every duel turn).
      track.addEventListener('pointerdown', (ev) => {
        ev.stopPropagation();
        this._powerDragHandler = setFromEvent;
        setFromEvent(ev);
      });
    }
  }

  updateCombo({ count = 0, frac = 0, label = 'COMBO' }) {
    const el = document.getElementById('hud-combo');
    if (!el) return;
    const show = count >= 2 && frac > 0;
    el.classList.toggle('hidden', !show);
    if (!show) return;
    const cEl = document.getElementById('hud-combo-count');
    const txt = `x${count}`;
    if (cEl.textContent !== txt) {
      cEl.textContent = txt;
      el.classList.remove('combo-pop');
      void el.offsetWidth; // restart the pop animation
      el.classList.add('combo-pop');
    }
    const lEl = document.getElementById('hud-combo-label');
    if (lEl.textContent !== label) lEl.textContent = label;
    document.getElementById('hud-combo-fill').style.width = `${Math.round(frac * 100)}%`;
    el.dataset.tier = count >= 12 ? '4' : count >= 8 ? '3' : count >= 5 ? '2' : '1';
  }

  showKillCamBanner(text) {
    const el = document.getElementById('hud-killcam');
    if (!el) return;
    el.textContent = text || '';
    el.classList.toggle('hidden', !text);
  }

  setTutorialHint(text) {
    const el = document.getElementById('hud-tutorial');
    if (!el) return;
    if (!text) {
      el.classList.add('hidden');
      return;
    }
    if (el.textContent !== text) el.textContent = text;
    el.classList.remove('hidden');
  }

  updateAimReticle({
    visible,
    curX = 0,
    curY = 0,
    bandFrom = null,
    tension = 0.78,
    pitchDeg = 32,
    yawDeg = 0,
    inSector = true,
    isCharging = false,
    outOfRange = false,
    targetTag = 'FORTRESS KEEP',
    hintText = ''
  }) {
    if (!this.aimReticleEl) return;
    if (!visible) {
      this.aimReticleEl.classList.add('hidden');
      return;
    }
    this.aimReticleEl.classList.remove('hidden');

    const r = isCharging ? 25 : 20;
    const circum = 2 * Math.PI * r;
    const arcLen = Math.max(0.05, Math.min(1, tension)) * circum;
    const strokeCol = !inSector
      ? '#64748b'
      : isCharging
      ? '#fb923c'
      : outOfRange
      ? '#facc15'
      : '#fbbf24';

    const bx = Math.min(window.innerWidth - 235, Math.max(16, curX + 26));
    const by = Math.max(66, Math.min(window.innerHeight - 135, curY - 24));
    const cls = !inSector ? 'out-of-sector' : isCharging ? 'charging-hot' : '';

    this.aimReticleEl.innerHTML = `
      <svg class="aim-chord-svg">
        ${bandFrom && inSector ? `<line x1="${bandFrom.x.toFixed(1)}" y1="${bandFrom.y.toFixed(1)}" x2="${curX}" y2="${curY}" stroke="${strokeCol}" stroke-opacity="0.5" stroke-width="${(1.5 + tension * 3.5).toFixed(1)}" stroke-dasharray="2 8" stroke-linecap="round"/>` : ''}
        <circle cx="${curX}" cy="${curY}" r="${r}" fill="rgba(15,18,26,0.22)" stroke="rgba(255,255,255,0.16)" stroke-width="2.5"/>
        ${
          inSector
            ? `<circle cx="${curX}" cy="${curY}" r="${r}" fill="none" stroke="${strokeCol}" stroke-width="${
                isCharging ? 4 : 2.6
              }" stroke-linecap="round" stroke-dasharray="${arcLen.toFixed(1)} ${circum.toFixed(
                1
              )}" transform="rotate(-90 ${curX} ${curY})"/>`
            : ''
        }
        <line x1="${curX - 11}" y1="${curY}" x2="${curX - 4}" y2="${curY}" stroke="${strokeCol}" stroke-width="2"/>
        <line x1="${curX + 4}" y1="${curY}" x2="${curX + 11}" y2="${curY}" stroke="${strokeCol}" stroke-width="2"/>
        <line x1="${curX}" y1="${curY - 11}" x2="${curX}" y2="${curY - 4}" stroke="${strokeCol}" stroke-width="2"/>
        <line x1="${curX}" y1="${curY + 4}" x2="${curX}" y2="${curY + 11}" stroke="${strokeCol}" stroke-width="2"/>
        <circle cx="${curX}" cy="${curY}" r="2.3" fill="${strokeCol}"/>
      </svg>
      <div class="aim-cursor-readout ${cls}" style="left:${bx}px; top:${by}px;">
        <span class="aim-target-tag">${inSector ? `⊕ ${targetTag}` : '⊘ OUTSIDE FIRING ARC'}</span>
        ${
          inSector
            ? `<strong>${Math.round(tension * 100)}%</strong> PWR • <strong>${Math.round(
                pitchDeg
              )}°</strong> ELV • <strong>${yawDeg >= 0 ? '+' : ''}${Math.round(yawDeg)}°</strong> YAW`
            : `Aim forward at the Keep (or Drag to Orbit)`
        }
        ${hintText ? `<span class="aim-sub-hint">${hintText}</span>` : ''}
      </div>
    `;
  }

  updateBattleHUD(data) {
    if (this.hudLayer.classList.contains('hidden')) return;

    const setTxt = (id, txt) => {
      const el = document.getElementById(id);
      if (el && el.textContent !== String(txt)) el.textContent = String(txt);
    };

    setTxt('hud-stage-name', data.stageName);
    setTxt('hud-mode-badge', data.modeBadge);
    setTxt('hud-objectives', `${data.objectivesTotal - data.objectivesRemaining} / ${data.objectivesTotal}`);
    setTxt('hud-destruction', `${data.destructionPercent}%`);
    setTxt('hud-score', data.score);
    setTxt('hud-shots', data.shotsText ?? '');
    setTxt('hud-stars', data.totalStars ?? 0);
    const shotsChip = document.getElementById('hud-shots-chip');
    if (shotsChip && data.shotsTitle && shotsChip.title !== data.shotsTitle) shotsChip.title = data.shotsTitle;
    setTxt('hud-gold', data.gold);

    // Camera-Relative Wind Compass!
    const windEl = document.getElementById('hud-wind');
    if (windEl) {
      const wx = data.wind[0] || 0;
      const wz = data.wind[2] || 0;
      const wMag = Math.hypot(wx, wz);
      const calm = wMag < 0.15;
      // Camera forward is -cos(az), -sin(az); compute screen-top angle for wind vector
      const windWorldAng = Math.atan2(wz, wx);
      const camFwdAng = Math.atan2(-Math.sin(data.cameraAzimuth || Math.PI), -Math.cos(data.cameraAzimuth || Math.PI));
      const relDeg = ((windWorldAng - camFwdAng) * 180) / Math.PI;
      const sig = `${wMag.toFixed(1)}:${Math.round(relDeg / 5)}`;
      if (windEl.dataset.sig !== sig) {
        windEl.dataset.sig = sig;
        windEl.innerHTML = `${renderWindCompassSvg(relDeg, calm)} <span>${calm ? 'Calm' : `${wMag.toFixed(1)}kt`}</span>`;
      }
    }

    // In-HUD Specialized Launcher Hot-Swap Select
    const lSelect = document.getElementById('hud-launcher-switcher');
    if (lSelect) {
      const sig = `${data.engineId}:${(data.unlockedEngines || []).join(',')}`;
      if (lSelect.dataset.sig !== sig) {
        lSelect.dataset.sig = sig;
        lSelect.innerHTML = Object.values(SIEGE_ENGINES)
          .filter((e) => (data.unlockedEngines || ['trebuchet']).includes(e.id))
          .map(
            (e) =>
              `<option value="${e.id}" ${e.id === data.engineId ? 'selected' : ''}>⚙ ${e.name}</option>`
          )
          .join('');
      }
      lSelect.disabled = !data.canSwapLauncher;
    }
    setTxt('hud-passive-line', `✦ ${data.enginePassive || 'Counterweight Loft'}`);

    // Royal Fury Gauge & Commander War-Power Medallions!
    const furyPct = Math.round(data.fury || 0);
    setTxt('hud-fury-pct', `${furyPct}%`);
    const furyFill = document.getElementById('hud-fury-fill');
    if (furyFill) furyFill.style.width = `${furyPct}%`;

    const wpWrap = document.getElementById('hud-war-powers-btns');
    if (wpWrap && !data.isOnlineDuel) {
      const wpSig = `${furyPct >= 40}:${furyPct >= 65}:${furyPct >= 90}:${data.highestUnlockedOp || 1}`;
      if (wpWrap.dataset.sig !== wpSig) {
        wpWrap.dataset.sig = wpSig;
        wpWrap.innerHTML = Object.values(COMMANDER_WAR_POWERS)
          .map((wp) => {
            const opUnlocked = (data.highestUnlockedOp || 1) >= wp.unlockOp;
            const ready = opUnlocked && furyPct >= wp.furyCost;
            return `
              <button
                class="war-power-btn ${ready ? 'wp-ready' : ''}"
                data-wp-id="${wp.id}"
                ${!ready ? 'disabled' : ''}
                title="${wp.description} (Costs ${wp.furyCost}% Fury)"
              >
                <span class="wp-key">[${wp.hotkey}]</span>
                <strong>${wp.shortName}</strong>
                <small>${opUnlocked ? `${wp.furyCost}% Fury` : `Op ${wp.unlockOp}`}</small>
              </button>
            `;
          })
          .join('');
        wpWrap.querySelectorAll('.war-power-btn').forEach((btn) => {
          btn.addEventListener('click', () => {
            this.callbacks.onTriggerWarPower?.(btn.dataset.wpId);
          });
        });
      }
    }

    setTxt('hud-power-val', `${Math.round(data.tension * 100)}%`);
    setTxt('hud-pitch-val', `${Math.round(data.pitchDeg)}°`);
    setTxt('hud-yaw-val', `${data.yawDeg >= 0 ? '+' : ''}${Math.round(data.yawDeg)}°`);
    setTxt('hud-aim-status', data.statusLabel);

    const fill = document.getElementById('hud-tension-fill');
    if (fill) fill.style.width = `${Math.round(data.tension * 100)}%`;

    const fireBtn = document.getElementById('btn-hud-fire');
    if (fireBtn) fireBtn.disabled = !data.canFireNow;

    // Active state highlights on top-right tactical buttons
    document.getElementById('btn-cam-map')?.classList.toggle('active-toggle', Boolean(data.overviewActive));
    document.getElementById('btn-cam-pip')?.classList.toggle('active-toggle', Boolean(data.pipEnabled));
    const xrayBtn = document.getElementById('btn-hud-xray');
    if (xrayBtn) {
      xrayBtn.classList.toggle('active-toggle', Boolean(data.xrayActive));
      xrayBtn.disabled = !data.xrayAllowed;
      xrayBtn.title = data.xrayAllowed
        ? 'Toggle Structural Weakpoint Pulse [X]'
        : 'Unlock Structural Weakpoint X-Ray Perk in Siege Workshop (400g)';
    }

    const touchAb = document.getElementById('btn-touch-ability');
    if (touchAb) {
      const inFlight = data.statusLabel && (data.canActivateAbility || data.inFlight);
      touchAb.classList.toggle('ready', Boolean(data.canActivateAbility));
      touchAb.classList.toggle('idle', !inFlight);
    }

    const abBanner = document.getElementById('hud-ability-banner');
    if (abBanner) {
      abBanner.classList.toggle('hidden', !data.canActivateAbility);
      if (data.canActivateAbility) setTxt('hud-ability-name', data.abilityBannerText);
    }

    const duelBanner = document.getElementById('hud-duel-banner');
    if (duelBanner) {
      duelBanner.classList.toggle('hidden', !data.duelBannerText);
      if (data.duelBannerText && duelBanner.textContent !== data.duelBannerText) {
        duelBanner.textContent = data.duelBannerText;
      }
    }

    this.spyglassOverlay.classList.toggle('hidden', !data.spyglassActive);
    this.pipFrame.classList.toggle('hidden', !data.pipVisible);

    const rack = document.getElementById('hud-quiver-rack');
    if (rack && rack.dataset.sig !== data.quiverSignature) {
      rack.dataset.sig = data.quiverSignature;
      rack.innerHTML = data.quiverItems
        .map(
          (item, idx) => `
          <button
            class="quiver-slot-btn ${item.selected ? 'selected' : ''} ${item.disabled ? 'disabled' : ''}"
            data-q-index="${idx}"
            ${item.disabled ? 'disabled' : ''}
            title="${item.hint}"
          >
            <span class="q-hotkey">[${idx + 1}]</span>
            <strong>${item.shortName}</strong>
            <small>${item.subLabel}</small>
          </button>
        `
        )
        .join('');

      rack.querySelectorAll('.quiver-slot-btn').forEach((btn) => {
        btn.addEventListener('click', () => {
          this.callbacks.onSelectQuiverIndex(Number(btn.dataset.qIndex));
        });
      });
    }
  }

  /**
   * Coalesces rapid duplicate/streak popups so collapsing towers never spam overlapping text!
   */
  spawnFloatingPopup(text, worldPos, style = 'normal') {
    // Upgrade existing DOMINO COLLAPSE popup in-place!
    if (style === 'domino') {
      const existing = this.activePopups.find((p) => p.style === 'domino' && p.ttl > 0.25);
      if (existing) {
        existing.el.textContent = text;
        existing.worldPos = [...worldPos];
        existing.ttl = 1.65;
        return;
      }
    }

    // Coalesce rapid same-frame KEYSTONE BREAK or GUARD CRUSHED popups
    if (style === 'keystone' || style === 'crush') {
      const baseLabel = text.split('!')[0];
      const recent = this.activePopups.find(
        (p) => p.baseLabel === baseLabel && p.maxTtl - p.ttl < 0.28
      );
      if (recent) {
        recent.count = (recent.count || 1) + 1;
        recent.el.textContent = `${recent.count}x ${text}`;
        recent.ttl = 1.55;
        return;
      }
    }

    // Cap total simultaneous floating popups at 6
    if (this.activePopups.length >= 6) {
      const oldest = this.activePopups.shift();
      oldest.el.remove();
    }

    const el = document.createElement('div');
    el.className = `floating-combat-popup popup-${style}`;
    el.textContent = text;
    this.popupLayer.appendChild(el);
    this.activePopups.push({
      el,
      style,
      baseLabel: text.split('!')[0],
      count: 1,
      worldPos: [...worldPos],
      riseY: 0,
      ttl: 1.55,
      maxTtl: 1.55
    });
  }

  /**
   * Projects 3D world coords and enforces 2D screen-space vertical repulsion (min Δy = 32px)!
   */
  updatePopups(dt, projectFn) {
    const projected = [];
    for (let i = this.activePopups.length - 1; i >= 0; i--) {
      const p = this.activePopups[i];
      p.ttl -= dt;
      p.riseY += dt * 2.1;
      if (p.ttl <= 0) {
        p.el.remove();
        this.activePopups.splice(i, 1);
        continue;
      }
      const scr = projectFn([p.worldPos[0], p.worldPos[1] + p.riseY, p.worldPos[2]]);
      if (!scr) {
        p.el.style.opacity = '0';
      } else {
        projected.push({ p, x: scr.x, y: Math.max(76, Math.min(window.innerHeight - 120, scr.y)) });
      }
    }

    // Sort top-to-bottom and push overlapping popups apart cleanly!
    projected.sort((a, b) => a.y - b.y);
    for (let i = 1; i < projected.length; i++) {
      for (let j = 0; j < i; j++) {
        if (Math.abs(projected[i].x - projected[j].x) < 195 && projected[i].y - projected[j].y < 32) {
          projected[i].y = projected[j].y + 32;
        }
      }
    }

    for (const item of projected) {
      item.p.el.style.left = `${item.x}px`;
      item.p.el.style.top = `${item.y}px`;
      item.p.el.style.opacity = String(Math.min(1, (item.p.ttl / item.p.maxTtl) * 1.4));
    }
  }

  showStageResultModal({
    victory,
    title,
    stars,
    finalScore,
    starThresholds = [2000, 3500, 5000],
    unusedAmmoCount,
    unusedAmmoGold,
    totalGold,
    destructionPercent,
    maxDominoStreak,
    hasNextOp,
    starTotal = null,
    nextOpGate = null,
    isArchitectTest,
    isDuel,
    isOnlineDuel = false,
    duelWinnerName = '',
    newlyUnlocked = []
  }) {
    this.modalLayer.dataset.kind = 'result';
    this.modalLayer.classList.remove('hidden');

    const starSpans = [1, 2, 3]
      .map(
        (n) =>
          `<span class="result-star ${victory && stars >= n ? 'earned' : 'empty'}" style="animation-delay:${
            n * 0.16
          }s">${victory && stars >= n ? '★' : '☆'}</span>`
      )
      .join('');

    const nextStarHint =
      victory && stars < 3 && !isDuel
        ? `<div class="next-star-hint">Next ★ at <strong>${starThresholds[stars]}</strong> pts</div>`
        : '';

    const unlockBannerHtml =
      newlyUnlocked.length > 0
        ? `<div class="result-unlock-banner">
             ★ NEW ROYAL ARSENAL UNLOCKED: <strong>${newlyUnlocked.join(' & ')}</strong>!
           </div>`
        : '';

    this.modalLayer.innerHTML = `
      <div class="siege-modal-card result-modal ${victory ? 'victory-border' : 'defeat-border'}">
        <div class="result-crest">${
          isOnlineDuel && !victory ? 'YOUR CROWN VAULT FELL' : victory ? 'FORTRESS DEMOLISHED!' : 'GARRISON HELD FAST'
        }</div>
        <h2>${title}</h2>
        ${!isDuel ? `<div class="result-big-stars">${starSpans}</div>${nextStarHint}` : ''}
        ${starTotal != null && !isDuel ? `<div class="next-star-hint" id="res-star-total">Total &#9733; <strong>${starTotal}</strong>/60${nextOpGate && nextOpGate.reason === 'stars' ? ` &bull; next op needs <strong>&#9733; ${nextOpGate.needed}</strong> (${nextOpGate.missing} more) - replay ops for stars` : ''}</div>` : ''}
        ${unlockBannerHtml}

        <div class="result-breakdown">
          <div class="res-row"><span>Total Structural Destruction</span><strong>${destructionPercent}%</strong></div>
          <div class="res-row"><span>Max Domino Collapse Chain</span><strong>${maxDominoStreak}x</strong></div>
          ${
            !isDuel
              ? `<div class="res-row"><span>Unused Ordnance Bonus (${unusedAmmoCount} left)</span><strong>+${unusedAmmoGold} Gold</strong></div>
                 <div class="res-row"><span>Final Siege Score</span><strong>${finalScore}</strong></div>
                 <div class="res-row highlight-gold"><span>Crown Gold Earned</span><strong>+${totalGold} Gold</strong></div>`
              : `<div class="res-row highlight-gold"><span>Crown Gold Earned</span><strong>+${totalGold} Gold</strong></div>`
          }
        </div>

        <div class="modal-btn-row">
          ${isOnlineDuel ? '' : `<button class="btn-ghost" id="btn-res-retry">↻ Replay Siege</button>`}
          ${
            isArchitectTest
              ? `<button class="btn-primary-siege" id="btn-res-back-arch">Back to Architect</button>`
              : isDuel
              ? `<button class="btn-primary-siege" id="btn-res-duel-lobby">Duel Arena</button>`
              : `<button class="btn-brass" id="btn-res-workshop">Workshop</button>
                 <button class="btn-brass" id="btn-res-map">World Map</button>
                 ${
                   victory && hasNextOp
                     ? `<button class="btn-primary-siege" id="btn-res-next">${nextOpGate && nextOpGate.reason === 'stars' ? `${HERALDIC_ICONS.lock} Next: &#9733; ${nextOpGate.needed} needed` : 'Next Operation →'}</button>`
                     : ''
                 }`
          }
        </div>
      </div>
    `;

    document.getElementById('btn-res-retry')?.addEventListener('click', () => {
      this.modalLayer.classList.add('hidden');
      this.callbacks.onRetryBattle();
    });
    document.getElementById('btn-res-back-arch')?.addEventListener('click', () => {
      this.modalLayer.classList.add('hidden');
      this.callbacks.onNavigate('architect');
    });
    document.getElementById('btn-res-duel-lobby')?.addEventListener('click', () => {
      this.modalLayer.classList.add('hidden');
      this.callbacks.onNavigate('duel');
    });
    document.getElementById('btn-res-workshop')?.addEventListener('click', () => {
      this.modalLayer.classList.add('hidden');
      this.callbacks.onNavigate('workshop');
    });
    document.getElementById('btn-res-map')?.addEventListener('click', () => {
      this.modalLayer.classList.add('hidden');
      this.callbacks.onNavigate('campaign');
    });
    document.getElementById('btn-res-next')?.addEventListener('click', () => {
      this.modalLayer.classList.add('hidden');
      this.callbacks.onNextCampaignOp();
    });
  }
}
