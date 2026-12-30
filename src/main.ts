import './styles/main.css';
import { GameEngine } from './game/GameEngine';
import { HUD } from './ui/HUD';

const canvasMount = document.getElementById('canvas-mount');
const hudRoot = document.getElementById('hud-root');

if (!canvasMount || !hudRoot) {
  throw new Error('Angus Angling failed to locate #canvas-mount or #hud-root');
}

let engine!: GameEngine;

const hud = new HUD(hudRoot, {
  onLaunch: () => engine.launchBoat(),
  onSelectSpot: (id) => engine.setSpot(id),
  onSelectWeather: (w) => engine.setWeather(w),
  onCycleWeather: () => engine.cycleWeather(),
  onSelectLure: (id) => engine.setLure(id),
  onToggleCamera: () => engine.toggleCameraView(),
  onToggleMute: () => engine.toggleMute(),
  onSetVolume: (channel, value) => engine.setVolume(channel, value),
  onSetFightMode: (mode) => engine.setFightMode(mode),
  onToggleFightMode: () => engine.toggleFightMode(),
  onResolveCatch: (keep) => engine.resolveCatch(keep),
  onReelHold: (held) => engine.setReelButtonHeld(held),
  onTwitch: () => engine.triggerTwitch(),
  onRodStick: (x, y, active) => engine.setRodStick(x, y, active),
  onSpeedDelta: (delta) => engine.setRetrieveSpeedDelta(delta),
  onAskSkipper: () => engine.askSkipper(),
  onDismissSkipperTip: () => engine.dismissSkipperTip(),
  onSkipperAction: (action) => engine.executeSkipperAction(action),
  onGetRenderDiag: () => engine.getRenderDiagnostics(),
  onToggleDirectGl: () => engine.toggleDirectGlMode(),
  onSetDrag: (val) => engine.setDragSetting(val),
  onDismissDebrief: () => engine.dismissDebrief(),
});

try {
  engine = new GameEngine(
    canvasMount,
    (state) => hud.render(state),
    (submerged) => hud.triggerUnderwaterTransition(submerged)
  );
} catch (err) {
  const msg = err instanceof Error ? err.message : String(err);
  console.error('[Angus Angling] Failed to initialize 3D engine:', err);
  hudRoot.innerHTML = `
    <div style="position:fixed;inset:0;display:flex;align-items:center;justify-content:center;padding:24px;background:#081217;color:#f5ebd4;font-family:system-ui,sans-serif;text-align:center;">
      <div style="max-width:420px;border:2px solid #c8943a;border-radius:12px;padding:20px;background:#111b1d;">
        <h2 style="margin:0 0 8px;font-size:18px;letter-spacing:0.06em;">3D Renderer Unavailable</h2>
        <p style="margin:0 0 12px;font-size:13px;color:#c8bfa8;line-height:1.45;">Your browser could not start the WebGL2 3D river scene.</p>
        <pre style="margin:0;padding:10px;border-radius:8px;background:#0a1113;color:#ecc46e;font-size:11px;white-space:pre-wrap;word-break:break-word;text-align:left;">${msg.replace(/[<>&]/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;' }[c] || c))}</pre>
      </div>
    </div>
  `;
}

window.addEventListener('beforeunload', () => {
  if (engine) engine.dispose();
  hud.dispose();
});
