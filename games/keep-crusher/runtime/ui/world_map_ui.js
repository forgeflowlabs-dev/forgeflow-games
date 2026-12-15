/**
 * Keep Crusher — Illustrated 4-Region Conquest World Map UI
 * Upgraded with Campaign Milestone Unlock Badges, Launcher Quick-Selector,
 * Vanguard Ordnance Swap & Endless Procedural Skirmishes!
 */

import { CAMPAIGN_REGIONS, CAMPAIGN_LEVELS } from '../data/campaign_levels.js';
import { ROYAL_CONTRACTS } from '../data/contracts.js';
import {
  SIEGE_ENGINES,
  PAYLOAD_TYPES,
  CAMPAIGN_UNLOCK_MILESTONES
} from '../data/siege_arsenal.js';
import { HERALDIC_ICONS } from './heraldic_icons.js';
import { opAccess } from '../sim/scoring.js';

/**
 * The "Unlock All Ops" cheat used to ship in the player-facing War-Table, letting anyone skip the
 * whole campaign (and all its unlock rewards) with one click. It is now a developer tool only:
 * shown on the local dev server (localhost / 127.0.0.1) or with ?dev=1 in the URL.
 */
export function isDevToolsEnabled() {
  if (typeof window === 'undefined') return false;
  const host = window.location.hostname;
  if (host === 'localhost' || host === '127.0.0.1' || host === '[::1]') return true;
  return new URLSearchParams(window.location.search).get('dev') === '1';
}

export class ConquestWorldMapUI {
  constructor(container, callbacks) {
    this.container = container;
    this.callbacks = callbacks;
    this.selectedLevelId = 'op_01';
    this.selectedContractId = 'none';
  }

  render(profile) {
    const selectedLevel =
      CAMPAIGN_LEVELS.find((l) => l.id === this.selectedLevelId) || CAMPAIGN_LEVELS[0];
    const region =
      CAMPAIGN_REGIONS.find((r) => r.id === selectedLevel.regionId) || CAMPAIGN_REGIONS[0];

    const totalStars = Object.values(profile.campaignStars || {}).reduce((a, b) => a + b, 0);

    let routeLinesSvg = '';
    for (let i = 0; i < CAMPAIGN_LEVELS.length - 1; i++) {
      const a = CAMPAIGN_LEVELS[i];
      const b = CAMPAIGN_LEVELS[i + 1];
      const unlocked = opAccess(profile, b.opNumber).playable;
      routeLinesSvg += `<line x1="${a.mapPos[0]}%" y1="${a.mapPos[1]}%" x2="${b.mapPos[0]}%" y2="${b.mapPos[1]}%"
        class="map-route-line ${unlocked ? 'unlocked' : 'locked'}" />`;
    }

    const regionLabels = [
      { id: 'greenwood', x: 24, y: 14, title: 'I. GREENWOOD FRONTIER' },
      { id: 'stormcoast', x: 43, y: 76, title: 'II. STORMCOAST HARBOR' },
      { id: 'frostpeak', x: 63, y: 10, title: 'III. FROSTPEAK CITADEL' },
      { id: 'ironcrown', x: 84, y: 15, title: 'IV. IRONCROWN CALDERA' }
    ]
      .map(
        (rl) =>
          `<div class="map-region-plaque" style="left:${rl.x}%; top:${rl.y}%">${rl.title}</div>`
      )
      .join('');

    const pinsHtml = CAMPAIGN_LEVELS.map((lvl) => {
      const access = opAccess(profile, lvl.opNumber);
      const unlocked = access.playable;
      const stars = profile.campaignStars?.[lvl.id] || 0;
      const isSelected = lvl.id === selectedLevel.id;
      const isBoss = lvl.opNumber % 5 === 0;
      const milestone = CAMPAIGN_UNLOCK_MILESTONES[lvl.opNumber];
      const starStr = '★'.repeat(stars) + '☆'.repeat(3 - stars);

      return `
        <button
          class="map-op-pin ${unlocked ? 'unlocked' : 'locked'} ${isSelected ? 'selected' : ''} ${isBoss ? 'boss-pin' : ''}"
          style="left:${lvl.mapPos[0]}%; top:${lvl.mapPos[1]}%"
          data-op-id="${lvl.id}"
          title="Op ${lvl.opNumber}: ${lvl.name}${access.reason === 'stars' ? ` • needs ${access.needed} total stars (you have ${access.have})` : ''}${milestone ? ` • Unlocks ${milestone.label}` : ''}"
        >
          ${milestone && stars === 0 ? `<span class="pin-reward-pip">★ NEW</span>` : ''}
          <span class="pin-medallion">${isBoss ? `♛${lvl.opNumber}` : lvl.opNumber}</span>
          <span class="pin-stars">${unlocked ? starStr : access.reason === 'stars' ? `${HERALDIC_ICONS.lock} &#9733;${access.needed}` : 'LOCKED'}</span>
        </button>
      `;
    }).join('');

    // Launcher Selector (Switch any unlocked Specialized Launcher right on the War-Table!)
    const launcherOptions = Object.values(SIEGE_ENGINES)
      .map((eng) => {
        const owned = profile.unlockedEngines.includes(eng.id);
        const sel = profile.selectedEngine === eng.id;
        return `<option value="${eng.id}" ${sel ? 'selected' : ''} ${!owned ? 'disabled' : ''}>
          ${owned ? `⚙ ${eng.name} (${eng.passiveName})` : `🔒 ${eng.name} (Op ${eng.campaignUnlockOp} / Workshop)`}
        </option>`;
      })
      .join('');

    const vanguardChoice = profile.vanguardPayload || 'default';
    const unlockedOptions = [
      `<option value="default" ${vanguardChoice === 'default' ? 'selected' : ''}>Curated Quiver (Default)</option>`,
      ...(profile.unlockedPayloads || []).map((pid) => {
        const p = PAYLOAD_TYPES[pid];
        return `<option value="${pid}" ${vanguardChoice === pid ? 'selected' : ''}>Swap Lead Shot: ${
          p ? p.name : pid
        }</option>`;
      })
    ].join('');

    const effectiveQuiver = [...selectedLevel.quiver];
    if (vanguardChoice !== 'default' && PAYLOAD_TYPES[vanguardChoice]) {
      effectiveQuiver[0] = vanguardChoice;
    }

    const quiverBadges = effectiveQuiver
      .map((pid, idx) => {
        const p = PAYLOAD_TYPES[pid];
        return `<span class="briefing-ammo-chip ${idx === 0 && vanguardChoice !== 'default' ? 'custom-lead' : ''}">${
          p ? p.shortName : pid
        }</span>`;
      })
      .join('');

    const milestoneDef = CAMPAIGN_UNLOCK_MILESTONES[selectedLevel.opNumber];
    const milestoneHtml = milestoneDef
      ? `<div class="drawer-milestone-callout">
           ${HERALDIC_ICONS.crown}
           <div>
             <strong>CONQUEST REWARD: ${milestoneDef.label}</strong>
             <small>${
               (profile.campaignStars?.[selectedLevel.id] || 0) > 0
                 ? '✓ Claimed & Unlocked in Your Armory!'
                 : 'Complete this operation to unlock permanently!'
             }</small>
           </div>
         </div>`
      : '';

    const contractOptions = ROYAL_CONTRACTS.map(
      (c) => `
        <div class="contract-card ${this.selectedContractId === c.id ? 'active' : ''}" data-contract-id="${c.id}">
          <span class="wax-seal-radio ${this.selectedContractId === c.id ? 'checked' : ''}"></span>
          <div>
            <div class="contract-name">${c.name}</div>
            <div class="contract-sub">${c.subtitle}</div>
          </div>
        </div>
      `
    ).join('');

    const selAccess = opAccess(profile, selectedLevel.opNumber);
    const canLaunch = selAccess.playable;
    const launchLabel = canLaunch
      ? `${HERALDIC_ICONS.swords} LAUNCH SIEGE ASSAULT`
      : selAccess.reason === 'stars'
      ? `${HERALDIC_ICONS.lock} ${selAccess.needed} STARS NEEDED (${selAccess.missing} MORE)`
      : `${HERALDIC_ICONS.lock} COMPLETE PREVIOUS OP`;
    const gateNote = selAccess.reason === 'stars'
      ? `<div class="drawer-milestone-callout" id="star-gate-note"><div><strong>&#9733; ${selAccess.have} / ${selAccess.needed} stars</strong><small>Replay earlier operations to earn more stars (2 and 3 star clears count). Every op below this one is open.</small></div></div>`
      : '';
    const windSpeed = Math.hypot(selectedLevel.wind[0], selectedLevel.wind[2]).toFixed(1);
    const windDirLabel =
      Number(windSpeed) < 0.15
        ? 'Calm'
        : `${selectedLevel.wind[0] < -0.3 ? 'Headwind' : selectedLevel.wind[0] > 0.3 ? 'Tailwind' : 'Crosswind'}`;

    this.container.innerHTML = `
      <div class="campaign-shell">
        <header class="campaign-topbar">
          <div class="topbar-left">
            <button class="btn-brass btn-sm" id="btn-map-back">← Main Hall</button>
            <div class="campaign-heading">
              <h2>ROYAL CONQUEST WAR-TABLE</h2>
              <span>Stars: <strong>${totalStars}/60 ★</strong> • Launchers: <strong>${profile.unlockedEngines.length}/6</strong> • Ordnance: <strong>${profile.unlockedPayloads.length}/9</strong></span>
            </div>
          </div>
          <div class="topbar-right">
            <div class="gold-pill">${HERALDIC_ICONS.crown} <strong>${profile.crownGold}</strong> Crown Gold</div>
            <button class="btn-brass btn-sm" id="btn-map-skirmish" title="Endless Procedural Siege Bounty">${HERALDIC_ICONS.swords} Endless Skirmish</button>
            <button class="btn-brass btn-sm" id="btn-map-workshop">${HERALDIC_ICONS.anvil} Siege Workshop</button>
            ${
              isDevToolsEnabled()
                ? `<button class="btn-ghost btn-sm" id="btn-map-unlock-all" title="Developer build only: unlock all 20 Operations">
              ${profile.highestUnlockedOp >= 20 ? '✓ All 20 Ops Open' : 'Unlock All Ops (Dev)'}
            </button>`
                : ''
            }
          </div>
        </header>

        <div class="campaign-body">
          <div class="map-board-frame">
            <div class="map-artwork-stage" id="map-artwork-stage">
              <img src="./assets/conquest_map.jpg" alt="Conquest World Map" class="map-artwork-img" draggable="false" />
              <svg class="map-routes-svg" preserveAspectRatio="none">
                ${routeLinesSvg}
              </svg>
              ${regionLabels}
              ${pinsHtml}
            </div>
          </div>

          <aside class="mission-briefing-drawer">
            <div class="drawer-region-tag" style="border-color:${region.color}; color:${region.color}">
              Region ${region.index} • ${region.name}
            </div>
            <h3 class="drawer-title">Op ${selectedLevel.opNumber}: ${selectedLevel.name}</h3>
            <div class="drawer-stars-row">
              Best Rating:
              <span class="gold-stars">${'★'.repeat(profile.campaignStars?.[selectedLevel.id] || 0)}${'☆'.repeat(3 - (profile.campaignStars?.[selectedLevel.id] || 0))}</span>
              <span class="high-score-tag">High: ${profile.campaignHighScores?.[selectedLevel.id] || 0}</span>
            </div>

            ${milestoneHtml}

            <p class="drawer-desc">${selectedLevel.briefing}</p>

            <div class="drawer-intel-grid">
              <div class="intel-box">
                <span class="intel-label">Fortress Structure</span>
                <strong>${selectedLevel.blocks.length} 3D Pieces</strong>
              </div>
              <div class="intel-box">
                <span class="intel-label">Forecast Wind</span>
                <strong>${windSpeed} kt (${windDirLabel})</strong>
              </div>
            </div>

            <div class="drawer-section-label">Active Siege Launcher Chassis</div>
            <select id="map-launcher-select" class="arch-select" style="width:100%;">
              ${launcherOptions}
            </select>

            <div class="drawer-section-label">Siege Quiver & Lead Slot (+${profile.upgrades?.quiver || 0} Bonus)</div>
            <select id="map-vanguard-select" class="arch-select" style="width:100%; margin-bottom:3px;">
              ${unlockedOptions}
            </select>
            <div class="drawer-quiver-row">${quiverBadges}</div>

            <div class="drawer-section-label">Royal Siege Contract (Optional Mutator)</div>
            <div class="contracts-list">${contractOptions}</div>

            ${gateNote}
            <button
              class="btn-primary-siege btn-launch-mission"
              id="btn-launch-campaign-op"
              ${canLaunch ? '' : 'disabled'}
            >
              ${launchLabel}
            </button>
          </aside>
        </div>
      </div>
    `;

    this.container.querySelector('#btn-map-back')?.addEventListener('click', () => {
      this.callbacks.onBack?.();
    });
    this.container.querySelector('#btn-map-workshop')?.addEventListener('click', () => {
      this.callbacks.onOpenWorkshop?.();
    });
    this.container.querySelector('#btn-map-skirmish')?.addEventListener('click', () => {
      this.callbacks.onLaunchSkirmish?.();
    });
    this.container.querySelector('#btn-map-unlock-all')?.addEventListener('click', () => {
      this.callbacks.onUnlockAllOps?.();
    });
    this.container.querySelector('#map-launcher-select')?.addEventListener('change', (e) => {
      this.callbacks.onSelectLauncher?.(e.target.value);
      this.render(profile);
    });
    this.container.querySelector('#map-vanguard-select')?.addEventListener('change', (e) => {
      this.callbacks.onSelectVanguard?.(e.target.value);
      this.render(profile);
    });

    this.container.querySelectorAll('.map-op-pin').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.selectedLevelId = btn.dataset.opId;
        this.callbacks.onSelectPin?.(this.selectedLevelId);
        this.render(profile);
      });
    });

    this.container.querySelectorAll('.contract-card').forEach((card) => {
      card.addEventListener('click', () => {
        this.selectedContractId = card.dataset.contractId;
        this.render(profile);
      });
    });

    this.container.querySelector('#btn-launch-campaign-op')?.addEventListener('click', () => {
      if (!canLaunch) return;
      this.callbacks.onLaunchMission?.(this.selectedLevelId, this.selectedContractId);
    });
  }
}
