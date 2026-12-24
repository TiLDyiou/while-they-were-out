import { useEffect } from 'react';
import { useThree } from '@react-three/fiber';
import {
  actionTriggerRef,
  inputRef,
  playerPosRef,
  railBuilderActionsRef,
  sleighRideAnchorRef,
  snowballChargeRef,
  useGameStore,
} from '../../stores/useGameStore';

export function usePlayerControls() {
  const { gl } = useThree();
  const setPointerLocked = useGameStore((s) => s.setPointerLocked);
  const mainCardOpen = useGameStore((s) => s.mainCardOpen);
  const authorChatOpen = useGameStore((s) => s.authorChatOpen);
  const magicTilesOpen = useGameStore((s) => s.magicTilesOpen);
  const cardOpen = useGameStore((s) => s.cardOpen);
  const activeCutscene = useGameStore((s) => s.activeCutscene);
  const missionGuide = useGameStore((s) => s.missionGuide);
  const freezeActive = useGameStore((s) => s.freezeActive);
  const sandboxFreezeActive = useGameStore((s) => s.sandboxFreezeActive);

  useEffect(() => {
    if (
      mainCardOpen ||
      authorChatOpen ||
      magicTilesOpen ||
      cardOpen ||
      activeCutscene !== null ||
      missionGuide !== null ||
      freezeActive ||
      sandboxFreezeActive
    ) {
      inputRef.moveX = 0;
      inputRef.moveZ = 0;
      inputRef.sprint = false;
      inputRef.jump = false;
      inputRef.interactHeld = false;
      sleighRideAnchorRef.beamActive = false;
      if (document.pointerLockElement) {
        document.exitPointerLock?.();
      }
    }
  }, [
    mainCardOpen,
    authorChatOpen,
    magicTilesOpen,
    cardOpen,
    activeCutscene,
    missionGuide,
    freezeActive,
    sandboxFreezeActive,
  ]);

  useEffect(() => {
    const keys = new Set<string>();

    const isBlocked = () => {
      const s = useGameStore.getState();
      return (
        s.gameMode === 'title' ||
        !s.hasEntered ||
        s.mainCardOpen ||
        s.authorChatOpen ||
        s.magicTilesOpen ||
        s.cardOpen ||
        s.activeCutscene !== null ||
        s.missionGuide !== null ||
        s.freezeActive ||
        s.sandboxFreezeActive
      );
    };

    const syncMove = () => {
      if (isBlocked()) {
        inputRef.moveX = 0;
        inputRef.moveZ = 0;
        inputRef.sprint = false;
        inputRef.jump = false;
        inputRef.interactHeld = false;
        return;
      }
      const fwd =
        (keys.has('KeyW') || keys.has('ArrowUp') ? 1 : 0) -
        (keys.has('KeyS') || keys.has('ArrowDown') ? 1 : 0);
      const right =
        (keys.has('KeyD') || keys.has('ArrowRight') ? 1 : 0) -
        (keys.has('KeyA') || keys.has('ArrowLeft') ? 1 : 0);

      if (fwd !== 0 || right !== 0) {
        inputRef.moveX = right;
        inputRef.moveZ = fwd;
      } else if (!keys.has('__touch_active__')) {
        inputRef.moveX = 0;
        inputRef.moveZ = 0;
      }
      inputRef.sprint = keys.has('ShiftLeft') || keys.has('ShiftRight');
      inputRef.jump = keys.has('Space');
      inputRef.interactHeld = keys.has('KeyE');
    };

    const isEditable = (target: EventTarget | null) =>
      target instanceof HTMLElement &&
      (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable);

    const dom = gl.domElement;
    let activeDragId: number | null = null;
    let lastX = 0;
    let lastY = 0;

    const tryLockPointer = () => {
      if (useGameStore.getState().isMobile) return;
      if (document.pointerLockElement === dom) return;
      try {
        const req = dom.requestPointerLock?.() as unknown as Promise<void> | undefined;
        req?.catch?.(() => {});
      } catch {
        // ignore transient browser cooldown after Escape
      }
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (isEditable(e.target) || isBlocked()) return;
      if (
        e.code === 'ArrowUp' ||
        e.code === 'ArrowDown' ||
        e.code === 'ArrowLeft' ||
        e.code === 'ArrowRight' ||
        e.code === 'Space'
      ) {
        e.preventDefault();
      }
      if (!e.repeat) {
        const gsNow = useGameStore.getState();
        if (gsNow.railBuilderOpen) {
          if (e.code === 'KeyU' || e.code === 'KeyZ' || e.code === 'Backspace') {
            railBuilderActionsRef.undo();
            return;
          }
          if (e.code === 'KeyR') {
            railBuilderActionsRef.clear();
            return;
          }
          if (e.code === 'KeyH') {
            railBuilderActionsRef.toggleHint();
            return;
          }
        }
        if (e.code === 'KeyE') {
          if (gsNow.ridingSleigh) {
            if (sleighRideAnchorRef.landed) {
              gsNow.setRidingSleigh(false);
            }
            return;
          }
          tryLockPointer();
          actionTriggerRef.interactCount += 1;
        } else if (e.code === 'KeyR') {
          actionTriggerRef.recruitCount += 1;
        } else if (e.code === 'KeyF') {
          if (gsNow.railBuilderOpen) {
            sleighRideAnchorRef.beamActive = true;
            return;
          }
          if (gsNow.ridingSleigh) {
            sleighRideAnchorRef.dropCount += 1;
            return;
          }
          if (gsNow.zoneBranches.snowfield === 'boss' && !gsNow.zonesDone.snowfield && gsNow.bossHud?.active) {
            tryLockPointer();
            if (!snowballChargeRef.charging) {
              snowballChargeRef.charging = true;
              snowballChargeRef.startedAt = performance.now();
              snowballChargeRef.power = 0;
            }
          }
        }
      }
      keys.add(e.code);
      syncMove();
    };

    const onKeyUp = (e: KeyboardEvent) => {
      if (e.code === 'KeyF') {
        sleighRideAnchorRef.beamActive = false;
      }
      if (e.code === 'KeyF' && snowballChargeRef.charging) {
        const effectiveStart = Math.max(
          snowballChargeRef.startedAt,
          playerPosRef.throwCooldownUntil
        );
        const elapsed = performance.now() - effectiveStart;
        snowballChargeRef.charging = false;
        snowballChargeRef.power = 0;
        if (elapsed >= -25) {
          snowballChargeRef.releasePower = Math.min(1, Math.max(0, elapsed) / 920);
          actionTriggerRef.throwSnowballCount += 1;
        }
      }
      keys.delete(e.code);
      syncMove();
    };

    const onBlur = () => {
      snowballChargeRef.charging = false;
      snowballChargeRef.power = 0;
      sleighRideAnchorRef.beamActive = false;
      keys.clear();
      syncMove();
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onBlur);

    const onPointerDown = (e: PointerEvent) => {
      if (isBlocked()) return;
      const gs = useGameStore.getState();
      if (document.pointerLockElement === dom) {
        if (gs.railBuilderOpen) {
          if (e.button === 0) sleighRideAnchorRef.beamActive = true;
          else if (e.button === 2) railBuilderActionsRef.undo();
          return;
        }
        if (e.button === 0 && gs.ridingSleigh) {
          sleighRideAnchorRef.dropCount += 1;
          return;
        }
        // Hold Left Click during Snowfield Heist to charge a Giant Bowling Snowball; tap for quick snowball!
        if (
          e.button === 0 &&
          gs.zoneBranches.snowfield === 'boss' &&
          !gs.zonesDone.snowfield &&
          gs.bossHud?.active
        ) {
          snowballChargeRef.charging = true;
          snowballChargeRef.startedAt = performance.now();
          snowballChargeRef.power = 0;
        }
        return;
      }
      if (!gs.isMobile && e.pointerType === 'mouse' && e.button === 0) {
        tryLockPointer();
        if (gs.railBuilderOpen) sleighRideAnchorRef.beamActive = true;
        else if (
          gs.zoneBranches.snowfield === 'boss' &&
          !gs.zonesDone.snowfield &&
          gs.bossHud?.active
        ) {
          snowballChargeRef.charging = true;
          snowballChargeRef.startedAt = performance.now();
          snowballChargeRef.power = 0;
        }
        return;
      }
      if (gs.railBuilderOpen && e.button === 2) {
        railBuilderActionsRef.undo();
        return;
      }
      if (e.pointerType === 'touch' && e.clientX < window.innerWidth * 0.5) return;
      if (e.pointerType === 'mouse' && e.button !== 0 && e.button !== 2) return;
      activeDragId = e.pointerId;
      lastX = e.clientX;
      lastY = e.clientY;
    };

    const onPointerMove = (e: PointerEvent) => {
      if (isBlocked()) return;
      if (document.pointerLockElement === dom) {
        inputRef.camDeltaX += e.movementX * 0.0045;
        inputRef.camDeltaY += e.movementY * 0.0038;
        return;
      }
      if (activeDragId !== e.pointerId) return;
      const dx = e.clientX - lastX;
      const dy = e.clientY - lastY;
      lastX = e.clientX;
      lastY = e.clientY;
      const sens = e.pointerType === 'touch' ? 0.0065 : 0.0055;
      inputRef.camDeltaX += dx * sens;
      inputRef.camDeltaY += dy * sens;
    };

    const endDrag = (e: PointerEvent) => {
      if (e.button === 0) {
        sleighRideAnchorRef.beamActive = false;
      }
      if (e.button === 0 && snowballChargeRef.charging) {
        const effectiveStart = Math.max(
          snowballChargeRef.startedAt,
          playerPosRef.throwCooldownUntil
        );
        const elapsed = performance.now() - effectiveStart;
        snowballChargeRef.charging = false;
        snowballChargeRef.power = 0;
        if (elapsed >= -25) {
          snowballChargeRef.releasePower = Math.min(1, Math.max(0, elapsed) / 920);
          actionTriggerRef.throwSnowballCount += 1;
        }
      }
      if (activeDragId === e.pointerId) activeDragId = null;
    };

    const onContextMenu = (e: MouseEvent) => {
      if (useGameStore.getState().railBuilderOpen) e.preventDefault();
    };

    const onWheel = (e: WheelEvent) => {
      if (isBlocked()) return;
      e.preventDefault();
      inputRef.zoomDelta += e.deltaY * 0.005;
    };

    const onPointerLockChange = () => {
      setPointerLocked(document.pointerLockElement === dom);
    };

    dom.addEventListener('pointerdown', onPointerDown);
    dom.addEventListener('contextmenu', onContextMenu);
    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', endDrag);
    window.addEventListener('pointercancel', endDrag);
    dom.addEventListener('wheel', onWheel, { passive: false });
    document.addEventListener('pointerlockchange', onPointerLockChange);

    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onBlur);
      dom.removeEventListener('pointerdown', onPointerDown);
      dom.removeEventListener('contextmenu', onContextMenu);
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', endDrag);
      window.removeEventListener('pointercancel', endDrag);
      dom.removeEventListener('wheel', onWheel);
      document.removeEventListener('pointerlockchange', onPointerLockChange);
    };
  }, [gl, setPointerLocked]);
}
