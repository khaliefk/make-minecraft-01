// Keyboard, mouse and pointer-lock wiring. The game itself owns the rules; this module only translates
// browser events into game calls and keeps the mouse captured while the player is in the world.

export class Input {
  constructor(canvas, game) {
    this.canvas = canvas;
    this.game = game;
    this.attached = false;
  }

  attach() {
    if (this.attached) return;
    this.attached = true;
    const canvas = this.canvas;
    const game = this.game;

    window.addEventListener('keydown', (event) => {
      if (event.code === 'Space' || event.code.startsWith('Arrow') || event.code === 'Tab') {
        event.preventDefault();
      }
      game.keyDown(event);
    });
    window.addEventListener('keyup', (event) => game.keyUp(event));
    window.addEventListener('blur', () => game.pause());

    canvas.addEventListener('mousedown', (event) => {
      event.preventDefault();
      if (event.button === 0 || event.button === 2) {
        if (game.state === 'playing' && document.pointerLockElement !== canvas) game.requestLock();
        game.mouseDown(event.button);
      }
    });
    window.addEventListener('mouseup', (event) => game.mouseUp(event.button));
    canvas.addEventListener('contextmenu', (event) => event.preventDefault());

    document.addEventListener('mousemove', (event) => {
      if (document.pointerLockElement === canvas) {
        game.look(event.movementX || 0, event.movementY || 0);
      }
    });

    canvas.addEventListener('wheel', (event) => {
      event.preventDefault();
      game.cycleSlot(event.deltaY > 0 ? 1 : -1);
    }, { passive: false });

    document.addEventListener('pointerlockchange', () => {
      game.onLockChange(document.pointerLockElement === canvas);
    });
    document.addEventListener('pointerlockerror', () => {
      game.onLockChange(false);
    });
  }
}
