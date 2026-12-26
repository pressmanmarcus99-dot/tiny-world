import { Game } from './game/game';
import { Hud } from './ui/hud';
import { Lobby } from './ui/lobby';
import { DEFAULT_CONFIG } from './game/config';
import { TouchControls } from './ui/touch';

declare global {
  interface Window {
    /** Test/debug hook used by scripts/e2e.mjs. */
    __f1?: Game;
    __touch?: TouchControls;
  }
}


/** The opening sequence is a presentation overlay; the town is initialized underneath it. */
function setupLivescapeTitle(): void {
  const root = document.getElementById('title-screen');
  if (!root || new URLSearchParams(location.search).has('autostart')) {
    root?.remove();
    return;
  }
  const brand = document.getElementById('intro-brand');
  const credit = document.getElementById('intro-credit');
  const menu = document.getElementById('title-menu');
  const fill = document.getElementById('title-loading-fill') as HTMLElement | null;
  const copy = document.getElementById('title-loading-copy');
  const button = document.getElementById('start-game') as HTMLButtonElement | null;
  const music = document.getElementById('livescape-title-audio') as HTMLAudioElement | null;
  if (!brand || !credit || !menu || !fill || !copy || !button || !music) return;

  window.setTimeout(() => {
    brand.classList.remove('active');
    credit.classList.add('active');
  }, 2400);
  window.setTimeout(() => {
    credit.classList.remove('active');
    menu.classList.add('active');
  }, 5000);

  const messages = [
    'Building your world…', 'Waking up Harborview…', 'Setting the scene…',
    'Getting everything ready…', 'Almost ready…',
  ];
  window.setTimeout(() => {
    let progress = 0;
    const timer = window.setInterval(() => {
      progress = Math.min(100, progress + 2);
      fill.style.width = `${progress}%`;
      copy.textContent = messages[Math.min(messages.length - 1, Math.floor(progress / 22))];
      if (progress >= 100) {
        window.clearInterval(timer);
        copy.textContent = 'Your story is ready.';
        button.disabled = false;
        button.classList.add('ready');
      }
    }, 115);
  }, 5000);

  button.addEventListener('click', () => {
    if (button.disabled) return;
    button.disabled = true;
    // Browsers allow audio playback because this is a direct player gesture.
    void music.play().catch((err) => console.warn('Livescape title music could not start:', err));
    root.classList.add('leaving');
    window.setTimeout(() => root.remove(), 1700);
  }, { once: true });
}

function boot(): void {
  const canvas = document.getElementById('game') as HTMLCanvasElement | null;
  if (!canvas) throw new Error('Missing #game canvas');
  const hud = new Hud(document);
  window.__touch = new TouchControls();
  try {
    const lobby = new Lobby(document);
    const game = new Game(canvas, hud, lobby);
    window.__f1 = game;
    // ?autostart skips the lobby (used by the automated browser tests).
    if (new URLSearchParams(window.location.search).has('autostart')) game.startSession({ ...DEFAULT_CONFIG });
    game.start();
  } catch (err) {
    console.error(err);
    hud.showError(err instanceof Error ? err.message : String(err));
  }
}

setupLivescapeTitle();
boot();
