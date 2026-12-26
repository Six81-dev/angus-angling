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
});

engine = new GameEngine(
  canvasMount,
  (state) => hud.render(state),
  (submerged) => hud.triggerUnderwaterTransition(submerged)
);

window.addEventListener('beforeunload', () => {
  engine.dispose();
  hud.dispose();
});
