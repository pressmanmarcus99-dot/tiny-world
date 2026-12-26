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

  let loadingDone = false;
  let musicDone = false;
  let needsGesture = false;
  let gameStarted = false;
  let fallbackTimer = 0;

  const updateButton = (): void => {
    if (gameStarted) return;
    // Keep the control visible throughout the sunset, including while audio plays.
    button.classList.add('ready');
    if (!loadingDone) {
      button.disabled = true;
      button.textContent = 'GETTING READY…';
      return;
    }
    button.disabled = false;
    if (musicDone) {
      button.textContent = 'START GAME';
    } else if (needsGesture) {
      button.textContent = 'PLAY SUNSET & MUSIC';
    } else {
      button.textContent = 'SKIP TO GAME';
    }
  };

  const finishMusic = (): void => {
    if (musicDone) return;
    musicDone = true;
    needsGesture = false;
    if (fallbackTimer) window.clearTimeout(fallbackTimer);
    updateButton();
  };

  music.addEventListener('ended', finishMusic, { once: true });
  music.addEventListener('error', finishMusic, { once: true });
  music.addEventListener('timeupdate', () => {
    if (Number.isFinite(music.duration) && music.duration > 0 &&
        music.currentTime >= music.duration - 0.2) finishMusic();
  });

  window.setTimeout(() => {
    brand.classList.remove('active');
    credit.classList.add('active');
  }, 2400);

  window.setTimeout(() => {
    credit.classList.remove('active');
    menu.classList.add('active');
    updateButton();
    // If metadata loads, use the real track length as a backup for a missed ended event.
    const startFallback = (): void => {
      if (Number.isFinite(music.duration) && music.duration > 0) {
        fallbackTimer = window.setTimeout(finishMusic, music.duration * 1000 + 2500);
      }
    };
    music.addEventListener('loadedmetadata', startFallback, { once: true });
    void music.play().then(() => {
      needsGesture = false;
      updateButton();
      startFallback();
    }).catch(() => {
      needsGesture = true;
      updateButton();
    });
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
        loadingDone = true;
        updateButton();
      }
    }, 115);
  }, 5000);

  button.addEventListener('click', () => {
    if (gameStarted || button.disabled || !loadingDone) return;
    if (!musicDone && needsGesture) {
      // The first click satisfies browser autoplay restrictions.
      needsGesture = false;
      button.textContent = 'SKIP TO GAME';
      void music.play().then(() => {
        updateButton();
        if (Number.isFinite(music.duration) && music.duration > 0) {
          fallbackTimer = window.setTimeout(finishMusic, music.duration * 1000 + 2500);
        }
      }).catch(finishMusic);
      return;
    }
    // A visible skip path prevents a failed or stalled media element trapping the player.
    if (!musicDone) finishMusic();
    if (!musicDone) return;
    gameStarted = true;
    button.disabled = true;
    root.classList.add('leaving');
    window.setTimeout(() => root.remove(), 1700);
  });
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
