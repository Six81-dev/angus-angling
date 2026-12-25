import { HUDState, LureId, SpotId, WeatherPreset } from '../game/types';
import { SPOTS, SPOT_LIST } from '../game/data/spots';
import { LURES, LURE_LIST } from '../game/data/lures';
import { SPECIES, TRIPLE_CROWN_SPECIES } from '../game/data/species';

export interface HUDCallbacks {
  onLaunch: () => void;
  onSelectSpot: (id: SpotId) => void;
  onSelectWeather: (w: WeatherPreset) => void;
  onSelectLure: (id: LureId) => void;
  onToggleCamera: () => void;
  onToggleMute: () => void;
  onResolveCatch: (keep: boolean) => void;
}

type DrawerMode = 'none' | 'tackle' | 'spots' | 'livewell' | 'controls';

export class HUD {
  private readonly root: HTMLElement;
  private readonly lensEl: HTMLElement;
  private readonly flashEl: HTMLElement;
  private readonly callbacks: HUDCallbacks;

  private drawer: DrawerMode = 'none';
  private lastState: HUDState | null = null;
  private sonarCanvas: HTMLCanvasElement | null = null;
  private lastKeySig = '';

  constructor(root: HTMLElement, callbacks: HUDCallbacks) {
    this.root = root;
    this.lensEl = document.getElementById('underwater-lens')!;
    this.flashEl = document.getElementById('splash-flash')!;
    this.callbacks = callbacks;

    this.root.addEventListener('click', this.handleDelegatedClick);
    window.addEventListener('keydown', this.handleHotkey);
  }

  private handleDelegatedClick = (e: MouseEvent): void => {
    const target = e.target as HTMLElement | null;
    if (!target) return;

    if (target.closest('#btn-launch-boat')) {
      this.callbacks.onLaunch();
      return;
    }
    const weatherBtn = target.closest('[data-weather]') as HTMLElement | null;
    if (weatherBtn) {
      this.callbacks.onSelectWeather(weatherBtn.dataset.weather as WeatherPreset);
      return;
    }
    if (target.closest('#btn-cam-toggle')) {
      this.callbacks.onToggleCamera();
      return;
    }
    if (target.closest('#btn-mute')) {
      this.callbacks.onToggleMute();
      return;
    }
    if (target.closest('#btn-help')) {
      this.drawer = this.drawer === 'controls' ? 'none' : 'controls';
      if (this.lastState) this.render(this.lastState, true);
      return;
    }
    if (target.closest('#btn-tackle')) {
      this.drawer = this.drawer === 'tackle' ? 'none' : 'tackle';
      if (this.lastState) this.render(this.lastState, true);
      return;
    }
    if (target.closest('#btn-spots')) {
      this.drawer = this.drawer === 'spots' ? 'none' : 'spots';
      if (this.lastState) this.render(this.lastState, true);
      return;
    }
    if (target.closest('#btn-livewell') || target.closest('#btn-captain-log')) {
      this.drawer = this.drawer === 'livewell' ? 'none' : 'livewell';
      if (this.lastState) this.render(this.lastState, true);
      return;
    }
    if (target.closest('#btn-close-drawer') || target.id === 'drawer-backdrop') {
      this.drawer = 'none';
      if (this.lastState) this.render(this.lastState, true);
      return;
    }
    const lureBtn = target.closest('[data-lure]') as HTMLElement | null;
    if (lureBtn) {
      this.callbacks.onSelectLure(lureBtn.dataset.lure as LureId);
      this.drawer = 'none';
      if (this.lastState) this.render(this.lastState, true);
      return;
    }
    const spotBtn = target.closest('[data-spot]') as HTMLElement | null;
    if (spotBtn) {
      this.callbacks.onSelectSpot(spotBtn.dataset.spot as SpotId);
      this.drawer = 'none';
      if (this.lastState) this.render(this.lastState, true);
      return;
    }
    if (target.closest('#btn-release')) {
      this.callbacks.onResolveCatch(false);
      return;
    }
    if (target.closest('#btn-keep')) {
      this.callbacks.onResolveCatch(true);
      return;
    }
  };

  private handleHotkey = (e: KeyboardEvent): void => {
    if (!this.lastState || this.lastState.phase === 'title') return;
    if (e.code === 'KeyT') {
      this.drawer = this.drawer === 'tackle' ? 'none' : 'tackle';
      this.render(this.lastState, true);
    } else if (e.code === 'KeyM') {
      this.drawer = this.drawer === 'spots' ? 'none' : 'spots';
      this.render(this.lastState, true);
    } else if (e.code === 'KeyL') {
      this.drawer = this.drawer === 'livewell' ? 'none' : 'livewell';
      this.render(this.lastState, true);
    } else if (e.code === 'KeyH') {
      this.drawer = this.drawer === 'controls' ? 'none' : 'controls';
      this.render(this.lastState, true);
    } else if (e.code === 'Escape' && this.drawer !== 'none') {
      this.drawer = 'none';
      this.render(this.lastState, true);
    }
  };

  public triggerUnderwaterTransition(submerged: boolean): void {
    this.lensEl.classList.toggle('active', submerged);
    this.flashEl.classList.remove('pulse');
    // Force reflow to restart flash transition cleanly
    void this.flashEl.offsetWidth;
    this.flashEl.classList.add('pulse');
  }

  public render(state: HUDState, force = false): void {
    this.lastState = state;
    this.lensEl.classList.toggle('active', state.isUnderwater);

    // Rebuild full chrome ONLY when discrete UI chrome state changes (prevents stale buttons!)
    const chromeSig = [
      state.phase === 'title' ? 'title' : 'game',
      state.phase === 'landed' ? (state.currentCatch?.id ?? 'landed') : 'noland',
      state.isUnderwater ? 1 : 0,
      state.spotId,
      state.weather,
      state.lureId,
      state.muted ? 1 : 0,
      this.drawer,
      state.tripleCrownCaught.join(','),
      state.catchLog.length,
    ].join('|');

    if (chromeSig !== this.lastKeySig || force) {
      this.lastKeySig = chromeSig;
      this.rebuildDom(state);
    }

    if (state.phase !== 'title') {
      this.updateDynamicTelemetry(state);
      this.drawSonar(state);
    }
  }

  private rebuildDom(s: HUDState): void {
    if (s.phase === 'title') {
      this.root.innerHTML = `
        <div class="title-overlay">
          <div class="title-brand">
            <div class="title-portrait-row">
              <img src="./textures/angus_caricature.png" alt="Captain Angus caricature portrait" class="title-angus-portrait" />
              <div>
                <div class="title-eyebrow">Wolastoq · Fredericton, New Brunswick</div>
                <h1 class="title-heading">ANGUS<br/>ANGLING</h1>
              </div>
            </div>
            <div class="title-rule"></div>
            <p class="title-sub">
              Cast from a red Lowe 165 Stinger aluminum bass boat beneath the Bill Thorpe Walking Bridge.
              Follow every lure straight below the surface to watch the strike unfold in real time.
            </p>
          </div>
          <div class="title-actions">
            <button id="btn-launch-boat" class="btn-launch hud-interactive">Launch Boat</button>
            <div class="title-meta">Saint John River Triple Crown · Muskie · Striped Bass · Shortnose Sturgeon</div>
          </div>
        </div>
      `;
      return;
    }

    const spot = SPOTS[s.spotId];
    const lure = LURES[s.lureId];
    const weathers: WeatherPreset[] = ['dawn', 'noon', 'sunset', 'mist'];

    const crownHtml = TRIPLE_CROWN_SPECIES.map((id) => {
      const caught = s.tripleCrownCaught.includes(id);
      const label = id === 'striped-bass' ? 'Striper' : id === 'sturgeon' ? 'Sturgeon' : 'Muskie';
      return `<span class="crown-badge ${caught ? 'caught' : ''}">${caught ? '★' : '○'} ${label}</span>`;
    }).join('');

    const drawerHtml =
      s.phase === 'landed' && s.currentCatch
        ? this.renderTrophyModal(s)
        : this.drawer !== 'none'
          ? this.renderDrawer(s)
          : '';

    this.root.innerHTML = `
      <!-- Top Left: Captain Medallion, Spot, Weather, Triple Crown -->
      <div class="hud-top-left hud-interactive">
        <div class="hud-panel spot-card spot-card-with-captain">
          <button id="btn-captain-log" class="captain-medallion-btn" title="Angus's Livewell & Log (L)" aria-label="Open Angus Livewell">
            <img src="./textures/angus_caricature.png" alt="Capt. Angus" class="captain-medallion-img" />
          </button>
          <div>
            <div class="spot-name">${spot.name}</div>
            <div class="spot-sub">${spot.coordinates} · ${spot.depthRangeFt[0]}–${spot.depthRangeFt[1]} ft</div>
          </div>
        </div>
        <div class="hud-panel weather-strip">
          ${weathers
            .map(
              (w) =>
                `<button class="weather-btn ${s.weather === w ? 'active' : ''}" data-weather="${w}">${w}</button>`
            )
            .join('')}
        </div>
        <div class="hud-panel crown-strip">
          <span class="crown-label">Crown</span>
          ${crownHtml}
        </div>
      </div>

      <!-- Top Right: Camera Toggle, Audio, Help -->
      <div class="hud-top-right hud-interactive">
        <button id="btn-cam-toggle" class="hud-chip-btn ${s.isUnderwater ? 'active' : ''}">
          ${s.isUnderwater ? 'Underwater Cam · V' : 'Deck Cam · V'}
        </button>
        <button id="btn-mute" class="hud-chip-btn">${s.muted ? 'Muted' : 'Audio'}</button>
        <button id="btn-help" class="hud-chip-btn">Controls · H</button>
      </div>

      <div id="hud-toast-slot"></div>

      <!-- Bottom Left: Live Lowrance 2D Sonar -->
      <div class="hud-panel sonar-widget">
        <div class="sonar-header">
          <span>Lowrance 2D</span>
          <span class="sonar-depth-val" id="sonar-depth-val">${s.bottomDepthFt} ft</span>
        </div>
        <canvas id="sonar-canvas" width="208" height="112"></canvas>
      </div>

      <!-- Bottom Center: Dynamic Phase Telemetry -->
      <div class="hud-center-bottom" id="hud-center-slot"></div>

      <!-- Bottom Right: Active Lure & Drawers -->
      <div class="hud-bottom-right hud-interactive">
        <div class="hud-panel active-lure-pill">
          <div class="lure-swatch" style="background:${lure.primaryColor}; box-shadow: 0 0 0 2px ${lure.accentColor};"></div>
          <div>
            <div class="lure-pill-name">${lure.name}</div>
            <div class="lure-pill-meta">${lure.variant} · ${lure.targetDepthFt[0]}–${lure.targetDepthFt[1]} ft</div>
          </div>
        </div>
        <div class="drawer-buttons">
          <button id="btn-tackle" class="hud-chip-btn">Tackle · T</button>
          <button id="btn-spots" class="hud-chip-btn">Spots · M</button>
          <button id="btn-livewell" class="hud-chip-btn">Log (${s.catchLog.length}) · L</button>
        </div>
      </div>

      ${drawerHtml}
    `;

    this.sonarCanvas = this.root.querySelector('#sonar-canvas');
  }

  private updateDynamicTelemetry(s: HUDState): void {
    const centerSlot = this.root.querySelector('#hud-center-slot');
    const toastSlot = this.root.querySelector('#hud-toast-slot');
    const depthEl = this.root.querySelector('#sonar-depth-val');
    if (depthEl) {
      const txt = `${s.bottomDepthFt} ft`;
      if (depthEl.textContent !== txt) depthEl.textContent = txt;
    }
    if (toastSlot) {
      const desiredToast = s.toastMessage
        ? `<div class="hud-toast">${escapeHtml(s.toastMessage)}</div>`
        : '';
      if (toastSlot.innerHTML !== desiredToast) toastSlot.innerHTML = desiredToast;
    }
    if (!centerSlot) return;

    const spot = SPOTS[s.spotId];
    let centerHtml = '';
    if (s.phase === 'charging') {
      centerHtml = `
        <div class="hud-panel power-bar-wrap">
          <div class="bar-label-row">
            <span>Cast Power</span>
            <span style="color:var(--amber)">${Math.round(10 + s.castPower * 28)}m · ${Math.round(s.castPower * 100)}%</span>
          </div>
          <div class="bar-track">
            <div class="bar-fill power" style="width:${Math.round(s.castPower * 100)}%"></div>
          </div>
        </div>
        <div class="context-hint">Release Click / Space to Cast</div>
      `;
    } else if (s.phase === 'strike') {
      centerHtml = `
        <div class="strike-alert">STRIKE · ${s.strikeSpeciesName ?? 'FISH ON'}</div>
        <div class="context-hint">Click or Press Space to Set the Hook!</div>
      `;
    } else if (s.phase === 'fighting') {
      const warnText =
        s.lineWarning === 'critical'
          ? 'CRITICAL TENSION!'
          : s.lineWarning === 'high'
            ? 'HIGH TENSION'
            : s.lineWarning === 'slack'
              ? 'KEEP LINE TAUT'
              : s.fishBreaching
                ? 'BREACHING!'
                : 'SWEET SPOT';
      const warnColor =
        s.lineWarning === 'critical' || s.lineWarning === 'high' ? '#ef4444' : '#6ee7dc';
      centerHtml = `
        <div class="hud-panel fight-bar-wrap">
          <div class="bar-label-row">
            <span>${s.hookedSpeciesName ?? 'Fish'} · ${s.fishDistanceFt} ft</span>
            <span style="color:${warnColor}">${warnText}</span>
          </div>
          <div class="bar-track" style="margin-bottom:8px;">
            <div class="bar-fill ${s.tension > 0.76 ? 'tension-high' : 'tension-ok'}" style="width:${Math.round(s.tension * 100)}%"></div>
          </div>
          <div class="bar-label-row" style="margin-bottom:4px;">
            <span>Fish Stamina</span>
            <span>Drag ${Math.round(s.dragSetting * 100)}%</span>
          </div>
          <div class="bar-track">
            <div class="bar-fill stamina" style="width:${Math.round(s.fishStamina * 100)}%"></div>
          </div>
        </div>
        <div class="context-hint">Hold Click to Reel · Scroll / Q-E Adjust Drag · Move Mouse to Steer Rod</div>
      `;
    } else if (s.phase === 'retrieving') {
      centerHtml = `
        ${s.followingCount > 0 ? `<div class="follow-alert">● ${s.followingSpecies ?? 'Fish'} Tracking Lure!</div>` : ''}
        <div class="hud-panel telemetry-box">
          <div class="telemetry-metric">
            <span class="metric-label">Lure Depth</span>
            <span class="metric-value teal">${s.lureDepthFt.toFixed(1)} ft</span>
          </div>
          <div class="metric-divider"></div>
          <div class="telemetry-metric">
            <span class="metric-label">Distance</span>
            <span class="metric-value">${s.lureDistanceFt} ft</span>
          </div>
          <div class="metric-divider"></div>
          <div class="telemetry-metric">
            <span class="metric-label">Action</span>
            <span class="metric-value amber" style="font-size:13px;">${s.lureActionLabel}</span>
          </div>
          <div class="metric-divider"></div>
          <div class="telemetry-metric">
            <span class="metric-label">Speed</span>
            <span class="metric-value">${Math.round(s.retrieveSpeed * 100)}%</span>
          </div>
        </div>
        <div class="context-hint">Hold Click / W Reel · Right-Click / Space Twitch · Scroll Speed · V Surface Peek</div>
      `;
    } else if (s.phase === 'ready') {
      centerHtml = `
        <div class="hud-panel telemetry-box">
          <div class="telemetry-metric">
            <span class="metric-label">Target Range</span>
            <span class="metric-value">${s.aimDistanceFt} ft</span>
          </div>
          <div class="metric-divider"></div>
          <div class="telemetry-metric">
            <span class="metric-label">River Depth</span>
            <span class="metric-value teal">${s.aimDepthFt} ft</span>
          </div>
          <div class="metric-divider"></div>
          <div class="telemetry-metric">
            <span class="metric-label">Current</span>
            <span class="metric-value amber">${spot.currentSpeed.toFixed(1)} m/s</span>
          </div>
        </div>
        <div class="context-hint">Move Mouse to Aim · Hold Left-Click or Space to Cast · 1–5 Quick Lures</div>
      `;
    }

    if (centerSlot.innerHTML !== centerHtml) {
      centerSlot.innerHTML = centerHtml;
    }
  }

  private renderDrawer(s: HUDState): string {
    if (this.drawer === 'tackle') {
      return `
        <div class="drawer-backdrop hud-interactive" id="drawer-backdrop">
          <div class="drawer-modal">
            <div class="drawer-header">
              <div class="drawer-title">Tackle Box</div>
              <button class="drawer-close" id="btn-close-drawer">Close · Esc</button>
            </div>
            <div class="drawer-body drawer-grid-2">
              ${LURE_LIST.map((l) => {
                const targetNames = l.bestSpecies.map((id) => SPECIES[id].name).join(' · ');
                return `
                  <button class="option-card ${s.lureId === l.id ? 'selected' : ''}" data-lure="${l.id}">
                    <div class="option-card-head">
                      <span class="option-card-title" style="display:flex;align-items:center;gap:8px;">
                        <span style="width:10px;height:10px;border-radius:50%;background:${l.primaryColor};display:inline-block;"></span>
                        ${l.name}
                      </span>
                      <span class="option-tag">Key ${l.hotkey}</span>
                    </div>
                    <div class="option-desc">${l.description}</div>
                    <div class="option-meta-row">${l.targetDepthFt[0]}–${l.targetDepthFt[1]} ft · ${l.shortAction}</div>
                    <div class="option-meta-row" style="color:var(--text-muted);margin-top:3px;">Best for: ${targetNames}</div>
                  </button>
                `;
              }).join('')}
            </div>
          </div>
        </div>
      `;
    }

    if (this.drawer === 'spots') {
      return `
        <div class="drawer-backdrop hud-interactive" id="drawer-backdrop">
          <div class="drawer-modal">
            <div class="drawer-header">
              <div class="drawer-title">Fredericton · Wolastoq River Spots</div>
              <button class="drawer-close" id="btn-close-drawer">Close · Esc</button>
            </div>
            <div class="drawer-body drawer-grid-2">
              ${SPOT_LIST.map((sp) => `
                <button class="option-card ${s.spotId === sp.id ? 'selected' : ''}" data-spot="${sp.id}">
                  <div class="option-card-head">
                    <span class="option-card-title">${sp.name}</span>
                    <span class="option-tag">${sp.depthRangeFt[0]}–${sp.depthRangeFt[1]} ft</span>
                  </div>
                  <div class="option-desc">${sp.description}</div>
                  <div class="option-meta-row">Current ${sp.currentSpeed.toFixed(2)} m/s · ${sp.structureNote}</div>
                </button>
              `).join('')}
            </div>
          </div>
        </div>
      `;
    }

    if (this.drawer === 'livewell') {
      const pbHtml = Object.entries(SPECIES)
        .map(([id, spec]) => {
          const pb = s.personalBests[id as keyof typeof s.personalBests];
          return `<div class="log-row"><span>${spec.tripleCrown ? '★ ' : ''}${spec.name}</span><span style="font-family:var(--font-mono);color:${pb ? 'var(--amber)' : 'var(--text-muted)'}">${pb ? `${pb.toFixed(1)} lb` : '—'}</span></div>`;
        })
        .join('');

      const recentHtml =
        s.catchLog.length === 0
          ? `<div class="option-desc" style="padding:10px 0;">No catches logged yet — cast beneath the Bill Thorpe Walking Bridge to get started.</div>`
          : s.catchLog
              .slice(0, 14)
              .map(
                (c) => `
                <div class="log-row">
                  <div>
                    <strong>${c.speciesName}</strong>
                    <span style="color:var(--text-muted);font-size:11px;margin-left:6px;">${c.spotName} · ${c.lureName}</span>
                  </div>
                  <span style="font-family:var(--font-mono);color:var(--teal);">${c.weightLb.toFixed(1)} lb · ${c.lengthIn.toFixed(1)}"</span>
                </div>
              `
              )
              .join('');

      return `
        <div class="drawer-backdrop hud-interactive" id="drawer-backdrop">
          <div class="drawer-modal">
            <div class="drawer-header">
              <div class="drawer-title">Angus’s Livewell & Personal Bests</div>
              <button class="drawer-close" id="btn-close-drawer">Close · Esc</button>
            </div>
            <div class="drawer-body">
              <div class="captain-profile-banner">
                <img src="./textures/angus_caricature.png" alt="Captain Angus" class="captain-profile-img" />
                <div>
                  <div class="captain-profile-name">Captain Angus</div>
                  <div class="captain-profile-stats">Total Logged: ${s.catchLog.length} · Triple Crown: ${s.tripleCrownCaught.length} / 3 · Lowe 165 Stinger</div>
                </div>
              </div>
              <div style="font-family:var(--font-mono);font-size:11px;letter-spacing:0.12em;text-transform:uppercase;color:var(--amber);">Personal Bests</div>
              <div class="drawer-body drawer-grid-2" style="padding:0;">${pbHtml}</div>
              <div style="font-family:var(--font-mono);font-size:11px;letter-spacing:0.12em;text-transform:uppercase;color:var(--amber);margin-top:10px;">Recent Catches</div>
              ${recentHtml}
            </div>
          </div>
        </div>
      `;
    }

    // Controls modal
    return `
      <div class="drawer-backdrop hud-interactive" id="drawer-backdrop">
        <div class="drawer-modal" style="width:min(520px,100%);">
          <div class="drawer-header">
            <div class="drawer-title">Boat & Tackle Controls</div>
            <button class="drawer-close" id="btn-close-drawer">Close · Esc</button>
          </div>
          <div class="drawer-body controls-list">
            <div class="control-row"><span>Aim Cast on River</span><span class="kbd">Mouse</span></div>
            <div class="control-row"><span>Charge & Cast / Set Hook</span><span class="kbd">Left Click / Space</span></div>
            <div class="control-row"><span>Reel Lure / Fight Fish</span><span class="kbd">Hold Left Click / W</span></div>
            <div class="control-row"><span>Twitch / Slash / Hop Lure</span><span class="kbd">Right Click / Space</span></div>
            <div class="control-row"><span>Retrieve Speed / Drag</span><span class="kbd">Scroll / Q · E</span></div>
            <div class="control-row"><span>Toggle Underwater / Boat Cam</span><span class="kbd">V</span></div>
            <div class="control-row"><span>Quick-Select Lures</span><span class="kbd">1 – 5</span></div>
            <div class="control-row"><span>Tackle Box / River Spots / Log</span><span class="kbd">T / M / L</span></div>
          </div>
        </div>
      </div>
    `;
  }

  private renderTrophyModal(s: HUDState): string {
    const c = s.currentCatch!;
    return `
      <div class="drawer-backdrop hud-interactive">
        <div class="drawer-modal trophy-modal">
          <img src="./textures/angus_caricature.png" alt="Captain Angus celebrating catch" class="trophy-portrait" />
          <div class="trophy-eyebrow">${s.newTripleCrownComplete ? 'WOLASTOQ TRIPLE CROWN COMPLETE!' : 'Angus Landed It Boat-Side!'}</div>
          <div class="trophy-species">${c.speciesName}</div>
          <div style="font-size:12px;color:var(--text-muted);">${c.spotName} · ${c.lureName}</div>
          <div class="trophy-badges">
            ${c.isPB ? '<span class="trophy-badge">Personal Best</span>' : ''}
            ${c.tripleCrown ? '<span class="trophy-badge">★ Triple Crown Species</span>' : ''}
          </div>
          <div class="trophy-stats">
            <div class="trophy-stat">
              <div class="metric-label">Weight</div>
              <div class="trophy-stat-num">${c.weightLb.toFixed(1)} lb</div>
            </div>
            <div class="trophy-stat">
              <div class="metric-label">Length</div>
              <div class="trophy-stat-num">${c.lengthIn.toFixed(1)}"</div>
            </div>
          </div>
          <div class="trophy-actions">
            <button id="btn-release" class="btn-secondary">Release</button>
            <button id="btn-keep" class="btn-launch" style="padding:12px 26px;">Log & Keep</button>
          </div>
        </div>
      </div>
    `;
  }

  /**
   * Draws real-time Lowrance 2D sonar reading: boat hull icon, riverbed contour,
   * active lure depth marker, and real fish arches synced to 3D fish positions!
   */
  private drawSonar(s: HUDState): void {
    const canvas = this.sonarCanvas;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const w = canvas.width;
    const h = canvas.height;
    const maxDistM = 40;
    const maxDepthM = Math.max(8, SPOTS[s.spotId].maxDepthM + 1.4);

    // Deep marine sonar gradient background
    const bg = ctx.createLinearGradient(0, 0, 0, h);
    bg.addColorStop(0, '#071b2d');
    bg.addColorStop(1, '#040d17');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, w, h);

    // Subtle range grid lines
    ctx.strokeStyle = 'rgba(125, 211, 252, 0.14)';
    ctx.lineWidth = 1;
    for (let i = 1; i <= 3; i++) {
      const gy = (i / 4) * h;
      ctx.beginPath();
      ctx.moveTo(0, gy);
      ctx.lineTo(w, gy);
      ctx.stroke();
    }

    // Riverbed depth contour profile
    if (s.sonarBottomSamples.length > 1) {
      ctx.beginPath();
      ctx.moveTo(0, h);
      s.sonarBottomSamples.forEach((depthM, idx) => {
        const px = (idx / (s.sonarBottomSamples.length - 1)) * w;
        const py = Math.min(h - 4, (depthM / maxDepthM) * h);
        ctx.lineTo(px, py);
      });
      ctx.lineTo(w, h);
      ctx.closePath();
      const bedGrad = ctx.createLinearGradient(0, h * 0.45, 0, h);
      bedGrad.addColorStop(0, '#c67d2d');
      bedGrad.addColorStop(0.28, '#6e421d');
      bedGrad.addColorStop(1, '#26170b');
      ctx.fillStyle = bedGrad;
      ctx.fill();
    }

    // Real-time fish arches
    for (const echo of s.sonarEchoes) {
      const ex = (Math.min(maxDistM, echo.distanceM) / maxDistM) * (w - 14) + 10;
      const ey = Math.min(h - 8, (echo.depthM / maxDepthM) * h);
      const r = 4 + echo.size * 5.2;
      ctx.strokeStyle =
        echo.state === 'follow' || echo.state === 'strike'
          ? '#ff5a5f'
          : echo.speciesId === 'muskie' || echo.speciesId === 'sturgeon' || echo.speciesId === 'striped-bass'
            ? '#facc15'
            : '#67e8f9';
      ctx.lineWidth = echo.state === 'follow' ? 3 : 2;
      ctx.beginPath();
      ctx.arc(ex, ey + 3, r, Math.PI * 1.15, Math.PI * 1.85);
      ctx.stroke();
    }

    // Active lure marker
    if (s.sonarLureDistM !== null && s.sonarLureDepthM !== null) {
      const lx = (Math.min(maxDistM, s.sonarLureDistM) / maxDistM) * (w - 14) + 10;
      const ly = Math.min(h - 6, (s.sonarLureDepthM / maxDepthM) * h);
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.arc(lx, ly, 3.2, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = 'rgba(255,255,255,0.45)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.arc(lx, ly, 6.5, 0, Math.PI * 2);
      ctx.stroke();
    }

    // Tiny red Lowe boat icon at top-left
    ctx.fillStyle = '#e03131';
    ctx.fillRect(2, 2, 16, 4);
  }

  public dispose(): void {
    this.root.removeEventListener('click', this.handleDelegatedClick);
    window.removeEventListener('keydown', this.handleHotkey);
  }
}

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}
