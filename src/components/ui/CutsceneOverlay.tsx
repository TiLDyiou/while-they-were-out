import { useEffect, useRef, useState } from 'react';
import { PLAYER_SPAWN } from '../../config/world';
import {
  actorMoodsRef,
  cameraOverrideRef,
  captureSnapshotRequestRef,
  celebrationTriggerRef,
  dioramaZonesRef,
  finaleFailReasonRef,
  particleBurstQueueRef,
  playerPosRef,
  playerTeleportRef,
  sleighRideAnchorRef,
  snowfieldGiftHaulRef,
  storySpeakerRef,
  useGameStore,
  type CutsceneId,
  type MoodIconKind,
  type StoryActorKey,
  type ZoneCenterInfo,
} from '../../stores/useGameStore';
import {
  playBellSfx,
  playClimaxFanfareSfx,
  playDialogueBlipSfx,
  playDoorShutSfx,
  playGiftOpenSfx,
  playMagicCastSfx,
  playTreeLightSfx,
} from '../../utils/soundEffects';
import { stopCarryoverPianoTrack } from './MagicTilesModal';

interface CutsceneShot {
  speaker: string;
  actorKey: StoryActorKey;
  clips?: Partial<Record<StoryActorKey, string>>;
  moods?: Partial<Record<StoryActorKey, MoodIconKind>>;
  pitch?: number;
  text: string;
  durationMs: number;
  camPos: [number, number, number];
  camTarget: [number, number, number];
  driftPos: [number, number, number];
  driftTarget: [number, number, number];
  /** Instant editorial angle cut without dark fade */
  cut?: boolean;
  /** Location/time transition cut with a brief soft dark fade */
  hardCut?: boolean;
  onStart?: () => void;
}

function zonePt(zc: ZoneCenterInfo, lx: number, ly: number, lz: number): [number, number, number] {
  const c = Math.cos(zc.rotY);
  const s = Math.sin(zc.rotY);
  return [zc.x + lx * c + lz * s, ly, zc.z - lx * s + lz * c];
}

function buildShots(id: CutsceneId): CutsceneShot[] {
  const zones = dioramaZonesRef.current;

  /* 1. Gia nhập thị trấn: chủ nhân vừa ra ngoài, tự hỏi sao sắp Giáng Sinh mà tối om & cây thông chưa thắp đèn */
  if (id === 'intro') {
    const px = PLAYER_SPAWN[0];
    const pz = PLAYER_SPAWN[2];
    return [
      {
        speaker: '',
        actorKey: 'player',
        clips: { player: 'Idle_B' },
        pitch: 430,
        text: 'Chủ nhân vừa đóng cửa ra ngoài đi chơi rồi... mà sao cả thị trấn hôm nay tối om thế này?',
        durationMs: 4200,
        hardCut: true,
        camPos: [px - 3.2, 2.4, pz + 5.0],
        camTarget: [0, 1.85, 3.2],
        driftPos: [px - 1.2, 2.6, pz + 4.6],
        driftTarget: [0, 2.0, 2.6],
        onStart: () => {
          playDoorShutSfx();
        },
      },
      {
        speaker: '',
        actorKey: 'player',
        clips: { player: 'Interact' },
        pitch: 430,
        text: 'Sắp tới Giáng Sinh mà cây thông giữa quảng trường cũng chưa ai thắp đèn. Đi một vòng xem mọi người đâu hết rồi.',
        durationMs: 4400,
        camPos: [px - 1.2, 2.6, pz + 4.6],
        camTarget: [0, 2.0, 2.6],
        driftPos: [1.6, 3.3, pz + 5.4],
        driftTarget: [0, 2.15, 2.2],
      },
    ];
  }

  /* 2. Gặp Phù Thủy đang cần trợ giúp bật lại đèn */
  if (id === 'zone_mageCorner' && zones) {
    const zc = zones.mageCorner;
    return [
      {
        speaker: 'Phù Thủy',
        actorKey: 'mage',
        clips: { mage: 'Waving', player: 'Idle_B' },
        pitch: 520,
        text: 'May quá có bạn ghé qua! Lúc nãy tôi định niệm phép thắp đèn cho cả thị trấn với cây thông.',
        durationMs: 4200,
        cut: true,
        camPos: zonePt(zc, -2.6, 2.45, 7.6),
        camTarget: zonePt(zc, -0.7, 1.35, 1.4),
        driftPos: zonePt(zc, -1.2, 2.5, 7.4),
        driftTarget: zonePt(zc, -0.6, 1.35, 1.5),
        onStart: () => {
          useGameStore.getState().setZoneBranch('mageCorner', 'magic');
        },
      },
      {
        speaker: 'Phù Thủy',
        actorKey: 'mage',
        clips: { mage: 'Hit_A', player: 'Idle_B' },
        pitch: 520,
        text: 'Mà không hiểu đọc lệch câu nào, cả khu bàn gỗ sập nguồn tối om luôn... Đừng hỏi sao không gạt công tắc pin nhé.',
        durationMs: 4500,
        cut: true,
        camPos: zonePt(zc, 1.3, 2.1, 6.2),
        camTarget: zonePt(zc, -1.1, 1.28, 2.2),
        driftPos: zonePt(zc, 0.5, 2.15, 6.0),
        driftTarget: zonePt(zc, -0.95, 1.28, 2.25),
      },
      {
        speaker: 'Phù Thủy',
        actorKey: 'mage',
        clips: { mage: 'Interact', player: 'Idle_B' },
        pitch: 520,
        text: 'Tôi làm phép lại một mình không kịp nhịp. Bạn mở cuốn sách đang bay ngay đây, đệm đúng giai điệu giúp tôi với!',
        durationMs: 4500,
        cut: true,
        camPos: zonePt(zc, -0.9, 2.25, 5.8),
        camTarget: zonePt(zc, -0.65, 1.25, 2.3),
        driftPos: zonePt(zc, 0.4, 2.35, 5.9),
        driftTarget: zonePt(zc, -0.55, 1.25, 2.3),
      },
    ];
  }

  /* 3. Chơi piano xong: thắp sáng đèn & Phù Thủy giới thiệu chỗ Trưởng Toa */
  if (id === 'done_mageCorner') {
    const zc = zones?.mageCorner;
    const magePos = zc ? zonePt(zc, -1.6, 0, 2.4) : ([3.6, 0, 5.2] as [number, number, number]);
    const px = Number.isFinite(playerPosRef.x) ? playerPosRef.x : magePos[0] + 1.4;
    const pz = Number.isFinite(playerPosRef.z) ? playerPosRef.z : magePos[2] + 0.5;
    const midX = (magePos[0] + px) * 0.5;
    const midZ = (magePos[2] + pz) * 0.5;

    const toPlazaLen = Math.hypot(-midX, -midZ) || 1;
    const dxP = -midX / toPlazaLen;
    const dzP = -midZ / toPlazaLen;
    const sideX = Math.abs(dxP) < 0.5 ? 1 : 0;
    const sideZ = Math.abs(dxP) < 0.5 ? 0 : 1;

    const beat1Start: [number, number, number] = [
      midX + dxP * 4.2 + sideX * 2.4,
      2.15,
      midZ + dzP * 4.2 + sideZ * 2.4,
    ];
    const beat1End: [number, number, number] = [
      midX + dxP * 5.0 + sideX * 3.0,
      2.45,
      midZ + dzP * 5.0 + sideZ * 3.0,
    ];
    const plazaHeroPos: [number, number, number] = [
      dxP * 14.2 + sideX * 4.8,
      4.4,
      dzP * 14.2 + sideZ * 4.8,
    ];
    const plazaOrbitMid: [number, number, number] = [
      dxP * 14.4 + sideX * 1.4,
      4.6,
      dzP * 14.4 + sideZ * 1.4,
    ];
    const plazaOrbitEnd: [number, number, number] = [
      dxP * 14.4 - sideX * 2.0,
      4.7,
      dzP * 14.4 - sideZ * 2.0,
    ];
    const beat4Start: [number, number, number] = [
      midX + dxP * 4.8 - sideX * 2.2,
      2.25,
      midZ + dzP * 4.8 - sideZ * 2.2,
    ];
    const beat4End: [number, number, number] = [
      midX + dxP * 5.2 - sideX * 1.0,
      2.35,
      midZ + dzP * 5.2 - sideZ * 1.0,
    ];

    return [
      {
        speaker: 'Phù Thủy',
        actorKey: 'mage',
        clips: { mage: 'Ranged_Magic_Spellcasting_Long', player: 'Idle_B' },
        pitch: 520,
        text: 'Chuẩn nhịp rồi đấy! Nào... Avada Kedavra!',
        durationMs: 3500,
        cut: true,
        camPos: beat1Start,
        camTarget: [midX, 1.4, midZ],
        driftPos: beat1End,
        driftTarget: [midX, 1.55, midZ],
        onStart: () => {
          particleBurstQueueRef.current.push({
            x: magePos[0],
            y: 1.85,
            z: magePos[2],
            kind: 'sparkle',
            count: 28,
          });
          window.setTimeout(() => {
            const st = useGameStore.getState();
            if (!st.townPowerOn) {
              st.setTownPowerOn(true);
              playMagicCastSfx();
              particleBurstQueueRef.current.push({
                x: magePos[0],
                y: 2.0,
                z: magePos[2],
                kind: 'sparkle',
                count: 52,
              });
            }
          }, 1350);
        },
      },
      {
        speaker: 'Phù Thủy',
        actorKey: 'mage',
        clips: { mage: 'Ranged_Magic_Raise', player: 'Idle_B' },
        pitch: 520,
        text: 'Sáng trưng rồi kìa! Cây thông giữa quảng trường lên đèn nhìn có không khí hẳn, phép thuật chuẩn thật.',
        durationMs: 4500,
        hardCut: true,
        camPos: plazaHeroPos,
        camTarget: [0, 2.8, 0],
        driftPos: plazaOrbitMid,
        driftTarget: [0, 2.85, 0],
        onStart: () => {
          const st = useGameStore.getState();
          if (!st.townPowerOn) st.setTownPowerOn(true);
          for (const frac of [0.38, 0.72]) {
            window.setTimeout(() => {
              particleBurstQueueRef.current.push({
                x: midX * (1 - frac),
                y: 2.4 + frac * 1.4,
                z: midZ * (1 - frac),
                kind: 'sparkle',
                count: 34,
              });
            }, Math.round(frac * 1050));
          }
          window.setTimeout(() => {
            const cur = useGameStore.getState();
            if (cur.treeStage !== 'lit') {
              cur.setTreeStage('lit');
              playTreeLightSfx();
              playBellSfx();
              particleBurstQueueRef.current.push({ x: 0, y: 5.6, z: 0, kind: 'sparkle', count: 68 });
              particleBurstQueueRef.current.push({ x: 0, y: 2.9, z: 0, kind: 'sparkle', count: 44 });
            }
          }, 1150);
        },
      },
      {
        speaker: 'Phù Thủy',
        actorKey: 'mage',
        clips: { mage: 'Interact', player: 'emote-yes' },
        pitch: 520,
        text: 'À tiện thể, bạn chạy qua chỗ Trưởng Toa phụ anh ấy một tay nhé. Từ tối tới giờ anh ấy đang rối tung ngoài ga đấy.',
        durationMs: 4200,
        camPos: plazaOrbitMid,
        camTarget: [0, 2.85, 0],
        driftPos: plazaOrbitEnd,
        driftTarget: [0, 2.8, 0],
        onStart: () => {
          const st = useGameStore.getState();
          if (!st.townPowerOn) st.setTownPowerOn(true);
          if (st.treeStage !== 'lit') {
            st.setTreeStage('lit');
            playTreeLightSfx();
          }
        },
      },
      {
        speaker: 'Phù Thủy',
        actorKey: 'mage',
        clips: { mage: 'Idle_B', player: 'Idle_B' },
        pitch: 520,
        text: 'Tại chủ nhân hồi chiều định bày lại tuyến tàu cho cả xóm mà mới tháo dở đống đường ray ra đã vội đi chơi mất, làm anh ấy loay hoay mãi.',
        durationMs: 4500,
        cut: true,
        camPos: beat4Start,
        camTarget: [midX, 1.35, midZ],
        driftPos: beat4End,
        driftTarget: [midX, 1.35, midZ],
      },
    ];
  }

  /* 4. Gặp Trưởng Toa */
  if (id === 'zone_railPond' && zones) {
    const zc = zones.railPond;
    return [
      {
        speaker: 'Trưởng Toa',
        actorKey: 'ranger',
        clips: { ranger: 'Waving', player: 'Idle_B' },
        pitch: 390,
        text: 'Ơ, bạn là người Phù Thủy nhờ qua phụ đấy hả? May quá, tuyến ray bị tháo sạch nên tàu tôi đứng im ở ga từ chiều tới giờ.',
        durationMs: 4300,
        cut: true,
        camPos: zonePt(zc, -3.4, 2.4, 6.4),
        camTarget: zonePt(zc, -1.2, 1.25, 1.1),
        driftPos: zonePt(zc, -1.8, 2.45, 6.3),
        driftTarget: zonePt(zc, -1.1, 1.25, 1.1),
      },
      {
        speaker: 'Trưởng Toa',
        actorKey: 'ranger',
        clips: { ranger: 'Interact', player: 'Idle_B' },
        pitch: 390,
        text: 'Tôi muốn nối lại vòng ray đi qua đủ mười ngôi nhà mà đứng dưới đất vướng mái nhà khuất tầm nhìn nên chẳng căn chuẩn được.',
        durationMs: 4400,
        camPos: zonePt(zc, -1.8, 2.45, 6.3),
        camTarget: zonePt(zc, -1.1, 1.25, 1.1),
        driftPos: zonePt(zc, -0.2, 2.5, 6.2),
        driftTarget: zonePt(zc, -1.0, 1.25, 1.1),
      },
      {
        speaker: 'Trưởng Toa',
        actorKey: 'ranger',
        clips: { ranger: 'Idle_B', player: 'Idle_B' },
        pitch: 390,
        text: 'Tôi gọi Chiến Binh với mấy bé thú cầm búa trực sẵn rồi. Bạn chỉ cần bay lên cao dẫn đường là cả đội ở dưới lắp theo ngay.',
        durationMs: 4500,
        cut: true,
        camPos: zonePt(zc, 1.2, 2.15, 5.2),
        camTarget: zonePt(zc, -1.5, 1.25, 1.0),
        driftPos: zonePt(zc, 0.2, 2.2, 5.1),
        driftTarget: zonePt(zc, -1.4, 1.25, 1.0),
      },
      {
        speaker: 'Trưởng Toa',
        actorKey: 'ranger',
        clips: { ranger: 'Cheering', player: 'Idle_B' },
        pitch: 390,
        text: 'Giờ bạn đi theo tôi ra bãi xe tuần lộc nhé. Mình lấy xe bay về lại ga tàu để bắt đầu nối ray!',
        durationMs: 4200,
        cut: true,
        camPos: zonePt(zc, -2.8, 2.35, 5.8),
        camTarget: zonePt(zc, -1.1, 1.3, 1.2),
        driftPos: zonePt(zc, -1.4, 2.5, 6.2),
        driftTarget: zonePt(zc, -0.9, 1.3, 1.4),
      },
    ];
  }

  /* 4B. Vừa lên xe tuần lộc: Trưởng Toa đứng ngay cạnh chỉ cách bay, sau đó cắt cảnh giới thiệu điểm hẹn ở Ga Nam */
  if (id === 'rail_takeoff_intro') {
    const sx = sleighRideAnchorRef.x;
    const sz = sleighRideAnchorRef.z;
    const fx = Math.sin(sleighRideAnchorRef.yaw);
    const fz = Math.cos(sleighRideAnchorRef.yaw);
    const p1: [number, number, number] = [sx + fx * 6.2 - fz * 3.4, 2.7, sz + fz * 6.2 + fx * 3.4];
    const p2: [number, number, number] = [sx + fx * 6.4 - fz * 1.6, 2.9, sz + fz * 6.4 + fx * 1.6];
    const p3: [number, number, number] = [sx + fx * 6.0 + fz * 1.4, 3.2, sz + fz * 6.0 - fx * 1.4];
    const t1: [number, number, number] = [sx + fx * 0.6 - fz * 0.8, 1.25, sz + fz * 0.6 + fx * 0.8];
    const t2: [number, number, number] = [sx + fx * 0.5 - fz * 0.5, 1.3, sz + fz * 0.5 + fx * 0.5];
    const t3: [number, number, number] = [sx + fx * 0.4 - fz * 0.2, 1.35, sz + fz * 0.4 + fx * 0.2];
    return [
      {
        speaker: 'Trưởng Toa',
        actorKey: 'ranger',
        clips: { ranger: 'Waving' },
        pitch: 390,
        text: 'Ngồi vững rồi nhé! Trước khi bay về ga tàu thì để tôi chỉ nhanh cách lái chiếc xe tuần lộc này đã.',
        durationMs: 4400,
        cut: true,
        camPos: p1,
        camTarget: t1,
        driftPos: p2,
        driftTarget: t2,
        onStart: () => {
          playBellSfx();
        },
      },
      {
        speaker: 'Trưởng Toa',
        actorKey: 'ranger',
        clips: { ranger: 'Interact' },
        pitch: 390,
        text: 'Bạn giữ Space để bay lên cao, bấm WASD để lượn tới lui, còn muốn hạ thấp xuống thì giữ phím Shift.',
        durationMs: 4600,
        camPos: p2,
        camTarget: t2,
        driftPos: p3,
        driftTarget: t3,
      },
      {
        speaker: 'Trưởng Toa',
        actorKey: 'ranger',
        clips: { ranger: 'Cheering' },
        pitch: 390,
        text: 'Tuyến ray phải xuất phát từ ga tàu nên giờ tôi chạy bộ về đầu ga đứng làm mốc chờ bạn bay sang nhé!',
        durationMs: 4600,
        hardCut: true,
        camPos: [9.2, 5.2, 27.2],
        camTarget: [2.2, 1.5, 19.0],
        driftPos: [6.6, 5.6, 27.6],
        driftTarget: [1.8, 1.5, 18.8],
      },
    ];
  }

  /* 4C. Bay tới chỗ Trưởng Toa ở ga tàu: chỉ rõ điểm bắt đầu, các điểm sáng, cách vẽ và điểm kết thúc */
  if (id === 'rail_start_brief') {
    return [
      {
        speaker: 'Trưởng Toa',
        actorKey: 'ranger',
        clips: { ranger: 'Waving' },
        pitch: 390,
        text: 'Bay khéo đấy! Ngay mũi tên xanh chỗ tôi đứng cạnh ga này chính là điểm xuất phát của tuyến đường ray.',
        durationMs: 4500,
        cut: true,
        camPos: [9.6, 6.2, 27.4],
        camTarget: [3.2, 1.5, 19.6],
        driftPos: [7.2, 6.8, 27.8],
        driftTarget: [2.8, 1.5, 19.6],
        onStart: () => {
          playBellSfx();
        },
      },
      {
        speaker: 'Trưởng Toa',
        actorKey: 'ranger',
        clips: { ranger: 'Interact' },
        pitch: 390,
        text: 'Từ đây bạn hãy dẫn đường ray luồn theo các lối tuyết trắng qua đủ mười vòng sáng cạnh nhà và nhớ chừa mặt đường nhựa ra nhé.',
        durationMs: 4700,
        cut: true,
        camPos: [5.4, 14.2, 27.2],
        camTarget: [1.2, 1.4, 3.0],
        driftPos: [0.6, 14.8, 27.4],
        driftTarget: [0.0, 1.4, 2.5],
      },
      {
        speaker: 'Trưởng Toa',
        actorKey: 'ranger',
        clips: { ranger: 'Interact' },
        pitch: 390,
        text: 'Bạn cứ bay tới đâu thì giữ chuột trái hoặc phím F để vẽ ray tới đó. Lỡ lệch tay thì nhấn U để thu hồi lại.',
        durationMs: 4600,
        camPos: [0.6, 14.8, 27.4],
        camTarget: [0.0, 1.4, 2.5],
        driftPos: [-4.4, 14.4, 27.2],
        driftTarget: [-1.2, 1.4, 3.5],
      },
      {
        speaker: 'Trưởng Toa',
        actorKey: 'ranger',
        clips: { ranger: 'Cheering' },
        pitch: 390,
        text: 'Qua đủ mười vòng sáng xong, bạn dẫn ray vòng về nối vào mũi tên vàng bên kia ga để khép kín tuyến tàu là xong!',
        durationMs: 4600,
        cut: true,
        camPos: [-8.8, 6.6, 27.6],
        camTarget: [-2.4, 1.5, 19.4],
        driftPos: [-6.2, 6.2, 27.2],
        driftTarget: [-1.6, 1.5, 19.4],
      },
    ];
  }

  /* 5. Xong nhiệm vụ Trưởng Toa: cận cảnh tàu lăn bánh rời ga -> cắt về quảng trường gợi ý dạo quanh cây thông */
  if (id === 'done_railPond') {
    return [
      {
        speaker: 'Trưởng Toa',
        actorKey: 'ranger',
        clips: { ranger: 'Cheering' },
        pitch: 390,
        text: 'Nghe tiếng còi tàu kìa, đoàn tàu lăn bánh êm ru rồi! Vòng ray bạn nối từ trên cao chuẩn thật đấy.',
        durationMs: 4500,
        hardCut: true,
        camPos: [7.6, 4.6, 26.8],
        camTarget: [2.4, 1.3, 19.6],
        driftPos: [10.4, 4.9, 26.2],
        driftTarget: [6.2, 1.3, 18.8],
      },
      {
        speaker: 'Trưởng Toa',
        actorKey: 'ranger',
        clips: { ranger: 'Waving' },
        pitch: 390,
        text: 'Điện đã sáng, tàu cũng chạy thông tuyến rồi. Mình quay về cây thông quảng trường xem đón lễ còn thiếu gì không nhé.',
        durationMs: 4500,
        hardCut: true,
        camPos: [5.4, 3.1, 12.2],
        camTarget: [1.8, 1.8, 1.8],
        driftPos: [3.4, 3.2, 12.4],
        driftTarget: [1.2, 1.9, 1.4],
      },
    ];
  }

  /* 6. Dạo gần cây thông phát hiện không thấy quà -> hỏi mọi người biết phản diện cuỗm hết */
  if (id === 'tree_missing_gifts') {
    return [
      {
        speaker: '',
        actorKey: 'player',
        clips: { player: 'Idle_B', mage: 'Idle_A', ranger: 'Idle_A' },
        pitch: 430,
        text: 'Ủa, khoan đã... Đèn thì sáng trưng mà sao dưới gốc cây thông lại trống trơn thế này?',
        durationMs: 4100,
        hardCut: true,
        camPos: [-4.6, 2.35, 9.6],
        camTarget: [-0.4, 1.45, 1.6],
        driftPos: [-3.0, 2.45, 9.8],
        driftTarget: [-0.2, 1.5, 1.8],
        onStart: () => {
          playerTeleportRef.x = -1.4;
          playerTeleportRef.y = 0.45;
          playerTeleportRef.z = 4.4;
          playerTeleportRef.yaw = Math.PI - 0.3;
          playerTeleportRef.pending = true;
          playBellSfx();
        },
      },
      {
        speaker: '',
        actorKey: 'player',
        clips: { player: 'Interact', mage: 'Idle_A', ranger: 'Idle_A' },
        pitch: 430,
        text: 'Quà Giáng Sinh của cả thị trấn đâu hết rồi, để hỏi mọi người quanh đây thử xem.',
        durationMs: 4000,
        cut: true,
        camPos: [-1.8, 2.4, 10.2],
        camTarget: [1.6, 1.35, 3.8],
        driftPos: [0.2, 2.45, 10.4],
        driftTarget: [2.2, 1.35, 4.0],
      },
      {
        speaker: 'Phù Thủy',
        actorKey: 'mage',
        clips: { mage: 'Waving', ranger: 'Idle_A', player: 'Idle_B' },
        moods: { mage: 'excl' },
        pitch: 520,
        text: 'Bạn đang tìm đống quà hả? Lúc nãy mất điện, nhóm Đạo Chích đã lẻn vào khuân sạch quà đi mất rồi.',
        durationMs: 4400,
        cut: true,
        camPos: [0.8, 2.15, 9.4],
        camTarget: [3.4, 1.3, 4.4],
        driftPos: [2.2, 2.2, 9.2],
        driftTarget: [3.6, 1.3, 4.3],
      },
      {
        speaker: 'Trưởng Toa',
        actorKey: 'ranger',
        clips: { ranger: 'Interact', mage: 'Idle_A', player: 'Idle_B' },
        moods: { ranger: 'excl' },
        pitch: 390,
        text: 'Nãy tôi thấy Hiệp Sĩ đuổi theo dấu xe kéo quà của tụi nó ra Bãi Đá Cũ rồi. Bạn mau chạy ra đó tiếp ứng ngay đi!',
        durationMs: 4400,
        camPos: [2.2, 2.2, 9.2],
        camTarget: [3.6, 1.3, 4.3],
        driftPos: [3.8, 2.9, 9.4],
        driftTarget: [5.6, 1.45, 1.8],
      },
    ];
  }

  /* 7. Gặp Hiệp Sĩ ngoài Pháo Đài Bãi Tuyết */
  if (id === 'zone_snowfield' && zones) {
    const zc = zones.snowfield;
    const playerHideout = zonePt(zc, 5.2, 0.45, 10.2);
    return [
      {
        speaker: 'Hiệp Sĩ',
        actorKey: 'knight',
        clips: { knight: 'Waving', player: 'Idle_A' },
        pitch: 310,
        text: 'Suỵt, ngồi thấp xuống bạn ơi. Nhìn phía sau bãi đá cũ kia kìa, cả núi quà của thị trấn nằm ở đó hết.',
        durationMs: 4400,
        cut: true,
        camPos: zonePt(zc, 7.2, 2.35, 13.6),
        camTarget: zonePt(zc, 3.8, 1.25, 2.6),
        driftPos: zonePt(zc, 5.8, 2.5, 13.5),
        driftTarget: zonePt(zc, 3.0, 1.3, 1.6),
        onStart: () => {
          playerTeleportRef.x = playerHideout[0];
          playerTeleportRef.y = playerHideout[1];
          playerTeleportRef.z = playerHideout[2];
          playerTeleportRef.yaw = zc.rotY + Math.PI;
          playerTeleportRef.pending = true;
          useGameStore.getState().setZoneBranch('snowfield', 'boss');
        },
      },
      {
        speaker: 'Hiệp Sĩ',
        actorKey: 'knight',
        clips: { knight: 'Idle_B', player: 'Idle_B' },
        pitch: 310,
        text: 'Tên cầm đầu là Đạo Chích. Hắn rủ mấy món đồ chơi lạc mùa bị bỏ quên trên bàn ra canh gác, định ôm quà chơi riêng.',
        durationMs: 4600,
        cut: true,
        camPos: zonePt(zc, 2.2, 3.6, 7.8),
        camTarget: zonePt(zc, 0, 1.25, -4.2),
        driftPos: zonePt(zc, -1.4, 3.7, 7.6),
        driftTarget: zonePt(zc, 0, 1.25, -3.8),
      },
      {
        speaker: 'Hiệp Sĩ',
        actorKey: 'knight',
        clips: { knight: 'Hit_A', player: 'Idle_B' },
        pitch: 310,
        text: 'Tụi nó đông quá nên tôi chỉ dám núp ngoài này theo dõi. May quá có bạn chạy ra tiếp ứng!',
        durationMs: 4200,
        cut: true,
        camPos: zonePt(zc, 3.6, 2.15, 5.4),
        camTarget: zonePt(zc, 6.2, 1.2, 9.8),
        driftPos: zonePt(zc, 4.6, 2.2, 5.2),
        driftTarget: zonePt(zc, 6.0, 1.2, 9.8),
      },
      {
        speaker: 'Hiệp Sĩ',
        actorKey: 'knight',
        clips: { knight: 'Interact', player: 'Idle_B' },
        pitch: 310,
        text: 'Tôi ở lại vòng xanh này nặn sẵn cầu tuyết cho bạn. Ra khỏi vòng chỉ cầm được tối đa bảy quả, hết cứ chạy về đây lấy thêm nhé!',
        durationMs: 4800,
        cut: true,
        camPos: zonePt(zc, 5.8, 3.4, 13.8),
        camTarget: zonePt(zc, 4.6, 1.0, 6.4),
        driftPos: zonePt(zc, 4.4, 3.5, 13.8),
        driftTarget: zonePt(zc, 4.0, 1.05, 5.8),
      },
    ];
  }

  /* 8. Thắng boss: gom quà về cây thông -> sắp 0 giờ Giáng Sinh -> chỉ còn cách dùng xe tuần lộc */
  if (id === 'done_snowfield') {
    const zc = zones?.snowfield;
    const isCorner = zc?.slot === 'ne_corner';
    const haulShot: CutsceneShot[] = zc
      ? [
          {
            speaker: 'Trưởng Toa',
            actorKey: 'ranger',
            clips: {},
            moods: {},
            pitch: 335,
            text: 'Đỉnh thật, dẹp gọn cả bọn rồi! Mọi người mau phụ Hiệp Sĩ gom hết quà chở về lại gốc cây thông thôi.',
            durationMs: 4800,
            hardCut: true,
            camPos: isCorner ? zonePt(zc, -12.4, 7.6, 6.4) : zonePt(zc, 7.8, 5.8, -0.4),
            camTarget: isCorner ? zonePt(zc, 1.4, 1.1, 2.6) : zonePt(zc, 0.4, 1.0, -8.8),
            driftPos: isCorner ? zonePt(zc, -10.4, 7.2, 10.2) : zonePt(zc, 1.0, 5.6, -0.8),
            driftTarget: isCorner ? zonePt(zc, 2.2, 1.1, 5.8) : zonePt(zc, 0.6, 1.0, -9.2),
          },
          {
            speaker: 'Chiến Binh',
            actorKey: 'barb',
            clips: {},
            moods: {},
            pitch: 270,
            text: 'Mấy hộp quà này nặng tay phết, bê xong đống này coi như khỏi cần chống đẩy cữ tối nay.',
            durationMs: 4800,
            camPos: isCorner ? zonePt(zc, -10.4, 7.2, 10.2) : zonePt(zc, 1.0, 5.6, -0.8),
            camTarget: isCorner ? zonePt(zc, 2.2, 1.1, 5.8) : zonePt(zc, 0.6, 1.0, -9.2),
            driftPos: isCorner ? zonePt(zc, -8.2, 6.8, 13.8) : zonePt(zc, -5.8, 5.6, -1.2),
            driftTarget: isCorner ? zonePt(zc, 2.8, 1.1, 9.4) : zonePt(zc, 0.8, 1.0, -9.6),
          },
        ]
      : [];

    return [
      ...haulShot,
      {
        speaker: 'Hiệp Sĩ',
        actorKey: 'knight',
        clips: { knight: 'Cheering', barb: 'Cheering', mage: 'Idle_A', ranger: 'Idle_A' },
        pitch: 310,
        text: 'Quà về đủ quanh cây thông rồi! Khoan đã... nhìn đồng hồ kìa, sắp tới giờ Giáng Sinh mất rồi.',
        durationMs: 4400,
        hardCut: true,
        camPos: [-4.8, 3.1, 12.6],
        camTarget: [0, 1.8, 2.2],
        driftPos: [-2.2, 3.2, 12.8],
        driftTarget: [0, 1.85, 2.2],
        onStart: () => {
          snowfieldGiftHaulRef.active = false;
          playerTeleportRef.x = 0;
          playerTeleportRef.y = 0.45;
          playerTeleportRef.z = 5.6;
          playerTeleportRef.yaw = Math.PI;
          playerTeleportRef.pending = true;
          playBellSfx();
        },
      },
      {
        speaker: 'Trưởng Toa',
        actorKey: 'ranger',
        clips: { ranger: 'Interact', knight: 'Idle_B', mage: 'Idle_A', barb: 'Idle_A' },
        pitch: 390,
        text: 'Sát giờ thế này đi bộ phát từng nhà không kịp đâu mà tàu lửa lại chỉ chạy vòng quanh chứ không dừng từng cửa được.',
        durationMs: 4600,
        cut: true,
        camPos: [2.6, 2.45, 10.2],
        camTarget: [0.4, 1.35, 4.2],
        driftPos: [1.0, 2.5, 10.3],
        driftTarget: [0.2, 1.35, 4.2],
      },
      {
        speaker: 'Phù Thủy',
        actorKey: 'mage',
        clips: { mage: 'Ranged_Magic_Raise', ranger: 'Waving', knight: 'Waving', barb: 'Cheering' },
        pitch: 520,
        text: 'Vậy chỉ còn cách dùng xe tuần lộc thôi! Bạn mau ra bãi xe bay lên thả quà xuống trước cửa đủ mười nhà nhé!',
        durationMs: 4500,
        camPos: [1.0, 2.5, 10.3],
        camTarget: [0.2, 1.35, 4.2],
        driftPos: [-0.8, 2.85, 11.2],
        driftTarget: [0.2, 1.45, 4.0],
      },
    ];
  }

  /* 9. Vừa cưỡi xe tuần lộc -> cắt cảnh thấy bọn phản diện xông ra phố -> cắt về góc sau lưng xe sẵn sàng cất cánh */
  if (id === 'finale_sleigh_ambush') {
    const sx = sleighRideAnchorRef.x;
    const sz = sleighRideAnchorRef.z;
    const fx = Math.sin(sleighRideAnchorRef.yaw);
    const fz = Math.cos(sleighRideAnchorRef.yaw);
    const p2Start: [number, number, number] = [
      sx - fx * 7.8 - fz * 3.2,
      3.4,
      sz - fz * 7.8 + fx * 3.2,
    ];
    const p2End: [number, number, number] = [
      sx - fx * 8.6 - fz * 1.4,
      3.8,
      sz - fz * 8.6 + fx * 1.4,
    ];
    return [
      {
        speaker: 'Hiệp Sĩ',
        actorKey: 'knight',
        clips: {},
        moods: { knight: 'red' },
        pitch: 320,
        text: 'Khoan đã bạn ơi! Đám Đạo Chích vừa tỉnh dậy, phát hiện mất sạch quà nên đang tràn ra khắp phố phá đám kia kìa!',
        durationMs: 4600,
        hardCut: true,
        camPos: [-3.2, 3.2, 13.8],
        camTarget: [1.1, 1.15, 8.3],
        driftPos: [-0.8, 3.35, 14.1],
        driftTarget: [1.3, 1.2, 8.4],
        onStart: () => {
          playBellSfx();
        },
      },
      {
        speaker: 'Trưởng Toa',
        actorKey: 'ranger',
        clips: {},
        pitch: 390,
        text: 'Cứ để bọn tôi ở dưới đất cản tụi nó lại! Bạn tập trung bay phát quà và nhớ lạng né cầu tuyết tụi nó ném lén lên nhé!',
        durationMs: 4600,
        hardCut: true,
        camPos: p2Start,
        camTarget: [sx + fx * 2.2, 1.5, sz + fz * 2.2],
        driftPos: p2End,
        driftTarget: [sx + fx * 2.6, 1.55, sz + fz * 2.6],
      },
    ];
  }

  /* 9B. Trúng đủ 5 cầu tuyết hoặc hết 90s -> cảnh xe tuần lộc hạ cánh xuống đường băng tuyết, bước xuống lên xe làm lại từ đầu */
  if (id === 'finale_sleigh_fail_land') {
    const sx = sleighRideAnchorRef.parkX;
    const sz = sleighRideAnchorRef.parkZ;
    const yaw = sleighRideAnchorRef.yaw;
    const fx = Math.sin(yaw);
    const fz = Math.cos(yaw);
    const rx = Math.cos(yaw);
    const rz = -Math.sin(yaw);
    const byHits = finaleFailReasonRef.reason === 'hits';
    const rem = finaleFailReasonRef.remainingGifts;
    const sec = finaleFailReasonRef.nextSeconds;
    const giftLabel = rem < 10 ? `phát nốt ${rem} hộp quà còn lại` : 'phát 10 hộp quà';
    return [
      {
        speaker: 'Trưởng Toa',
        actorKey: 'ranger',
        clips: { player: 'Idle_B' },
        pitch: 390,
        text: byHits
          ? `Xe trúng đủ 5 phát cầu tuyết nên chao đảo rồi! Lượt tới có ${sec} giây và 5 tim, sẵn sàng thì lên xe ${giftLabel} nhé!`
          : `Hết giờ mất rồi nên mình đáp xuống lấy đà lại nhé! Lượt tới có ${sec} giây và 5 tim, sẵn sàng thì lên xe ${giftLabel} nha!`,
        durationMs: 3600,
        hardCut: true,
        camPos: [sx + fx * 6.2 + rx * 2.8, 2.75, sz + fz * 6.2 + rz * 2.8],
        camTarget: [sx + fx * 0.4, 1.55, sz + fz * 0.4],
        driftPos: [sx + fx * 5.3 + rx * 2.1, 2.05, sz + fz * 5.3 + rz * 2.1],
        driftTarget: [sx + fx * 0.5, 0.95, sz + fz * 0.5],
      },
    ];
  }

  /* 10. Hoàn thành giao quà -> tụ tập quanh cây thông -> trao món quà đặc biệt -> chụp khung bưu thiếp & mở thiệp */
  if (id === 'finale_gift_cutscene') {
    return [
      {
        speaker: 'Phù Thủy',
        actorKey: 'mage',
        clips: { player: 'Idle_B', knight: 'Cheering', barb: 'Cheering', mage: 'Waving', ranger: 'Cheering' },
        pitch: 520,
        text: 'Giao đủ cả mười nhà trước giờ Giáng Sinh luôn! Giỏi ghê.',
        durationMs: 4300,
        hardCut: true,
        camPos: [-3.2, 3.1, 12.8],
        camTarget: [0, 2.0, 2.6],
        driftPos: [-1.2, 3.15, 12.6],
        driftTarget: [0, 2.0, 2.6],
        onStart: () => {
          playerTeleportRef.x = 0;
          playerTeleportRef.y = 0.45;
          playerTeleportRef.z = 5.6;
          playerTeleportRef.yaw = Math.PI;
          playerTeleportRef.pending = true;
          useGameStore.getState().setStoryPoseMode('celebrate');
          useGameStore.getState().triggerPetDanceParty();
          celebrationTriggerRef.count += 1;
          playBellSfx();
          particleBurstQueueRef.current.push({ x: 0, y: 1.4, z: 3.6, kind: 'sparkle', count: 44 });
        },
      },
      {
        speaker: 'Trưởng Toa',
        actorKey: 'ranger',
        clips: { player: 'Idle_B', knight: 'Cheering', barb: 'Cheering', mage: 'Cheering', ranger: 'Waving' },
        pitch: 390,
        text: 'May mà tối nay có bạn ghé qua, từ thắp sáng đèn, nối lại đường ray tới lấy lại đống quà việc nào cũng êm xuôi.',
        durationMs: 4300,
        camPos: [-1.2, 3.15, 12.6],
        camTarget: [0, 2.0, 2.6],
        driftPos: [0.8, 3.1, 12.5],
        driftTarget: [0, 1.95, 2.7],
      },
      {
        speaker: 'Hiệp Sĩ',
        actorKey: 'knight',
        clips: { player: 'Idle_B', knight: 'Interact', barb: 'Cheering', mage: 'Cheering', ranger: 'Cheering' },
        pitch: 320,
        text: 'Mọi người tụ lại quanh cây thông để tặng riêng bạn một món quà đặc biệt đây. Bạn mở ra xem đi!',
        durationMs: 4200,
        camPos: [0.8, 3.1, 12.5],
        camTarget: [0, 1.95, 2.7],
        driftPos: [2.0, 2.95, 11.8],
        driftTarget: [0, 1.85, 2.8],
      },
      {
        speaker: '',
        actorKey: 'group',
        clips: { player: 'emote-yes', knight: 'Cheering', barb: 'Cheering', mage: 'Cheering', ranger: 'Cheering' },
        pitch: 460,
        text: '',
        durationMs: 4400,
        camPos: [2.0, 2.95, 11.8],
        camTarget: [0, 1.85, 2.8],
        driftPos: [0.0, 3.15, 12.6],
        driftTarget: [0, 2.25, 2.2],
        onStart: () => {
          playGiftOpenSfx();
          playClimaxFanfareSfx();
          particleBurstQueueRef.current.push({ x: 0, y: 1.5, z: 3.6, kind: 'sparkle', count: 72 });
          particleBurstQueueRef.current.push({ x: 0, y: 2.2, z: 3.6, kind: 'heart', count: 28 });
          window.setTimeout(() => {
            captureSnapshotRequestRef.pending = true;
          }, 1800);
        },
      },
    ];
  }

  return [];
}

export function CutsceneOverlay() {
  const activeCutscene = useGameStore((s) => s.activeCutscene);
  const isMobile = useGameStore((s) => s.isMobile);
  const clearCutscene = useGameStore((s) => s.clearCutscene);
  const setGiftsMissingDiscovered = useGameStore((s) => s.setGiftsMissingDiscovered);
  const setFinaleDeliveryActive = useGameStore((s) => s.setFinaleDeliveryActive);
  const setFinaleAmbushSeen = useGameStore((s) => s.setFinaleAmbushSeen);
  const setMissionGuide = useGameStore((s) => s.setMissionGuide);
  const setStoryPoseMode = useGameStore((s) => s.setStoryPoseMode);
  const setCardOpen = useGameStore((s) => s.setCardOpen);
  const unlockFinale = useGameStore((s) => s.unlockFinale);
  const setZoneBranch = useGameStore((s) => s.setZoneBranch);

  const [shot, setShot] = useState<CutsceneShot | null>(null);
  const [cutFade, setCutFade] = useState(false);
  const shotsRef = useRef<CutsceneShot[]>([]);
  const idxRef = useRef(0);
  const timerRef = useRef<number | null>(null);
  const cutFadeTimerRef = useRef<number | null>(null);
  const shotStartedAtRef = useRef(0);

  const stopTimer = () => {
    if (timerRef.current) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    if (cutFadeTimerRef.current) {
      window.clearTimeout(cutFadeTimerRef.current);
      cutFadeTimerRef.current = null;
    }
  };

  const finishCutscene = (finishedId: CutsceneId | null) => {
    stopTimer();
    setCutFade(false);
    storySpeakerRef.clips = {};
    storySpeakerRef.speaker = '';
    storySpeakerRef.focusPos = null;
    actorMoodsRef.current = {};
    setShot(null);
    clearCutscene();

    if (finishedId === 'zone_railPond') {
      const st = useGameStore.getState();
      if (!st.zonesDone.railPond && !st.zoneBranches.railPond) {
        setZoneBranch('railPond', 'tracks');
      }
      return;
    }

    if (finishedId === 'rail_start_brief') {
      setMissionGuide('rail');
      return;
    }

    if (finishedId === 'done_mageCorner') {
      stopCarryoverPianoTrack(0.5);
      const st = useGameStore.getState();
      if (!st.townPowerOn) st.setTownPowerOn(true);
      if (st.treeStage !== 'lit') st.setTreeStage('lit');
      return;
    }

    if (finishedId === 'tree_missing_gifts') {
      setGiftsMissingDiscovered(true);
      return;
    }

    if (finishedId === 'zone_snowfield') {
      setMissionGuide('boss');
      return;
    }

    if (finishedId === 'done_snowfield') {
      snowfieldGiftHaulRef.active = false;
      if (Math.hypot(playerPosRef.x, playerPosRef.z) > 10) {
        playerTeleportRef.x = 0;
        playerTeleportRef.y = 0.45;
        playerTeleportRef.z = 5.6;
        playerTeleportRef.yaw = Math.PI;
        playerTeleportRef.pending = true;
      }
      setFinaleDeliveryActive(true);
      return;
    }

    if (finishedId === 'finale_sleigh_ambush') {
      setFinaleAmbushSeen(true);
      setMissionGuide('sleigh');
      return;
    }

    if (finishedId === 'finale_gift_cutscene') {
      unlockFinale();
      setStoryPoseMode('celebrate');
      setCardOpen(true);
    }
  };

  const playShot = (idx: number, cutsceneId: CutsceneId, manualSkip = false) => {
    stopTimer();
    const s = shotsRef.current[idx];
    if (!s) {
      finishCutscene(cutsceneId);
      return;
    }
    idxRef.current = idx;
    shotStartedAtRef.current = performance.now();
    setShot(s);
    storySpeakerRef.speaker = s.actorKey;
    storySpeakerRef.clips = s.clips ?? {};
    actorMoodsRef.current = s.moods ?? {};

    const effectiveDurationMs = s.text
      ? Math.max(Math.round(s.durationMs * 1.72), 4800 + s.text.length * 38)
      : s.durationMs;

    cameraOverrideRef.active = true;
    cameraOverrideRef.pos = s.camPos;
    cameraOverrideRef.target = s.camTarget;
    cameraOverrideRef.driftPos = s.driftPos;
    cameraOverrideRef.driftTarget = s.driftTarget;
    cameraOverrideRef.driftT = 0;
    cameraOverrideRef.driftDuration = Math.min(14, effectiveDurationMs / 1000);
    cameraOverrideRef.lerpSpeed = 2.8;
    if (s.hardCut || s.cut || manualSkip) {
      cameraOverrideRef.snapNext = true;
    }
    if (s.hardCut) {
      setCutFade(true);
      cutFadeTimerRef.current = window.setTimeout(() => setCutFade(false), 260);
    }

    s.onStart?.();
    if (s.text) playDialogueBlipSfx(s.pitch ?? 400);

    timerRef.current = window.setTimeout(() => {
      playShot(idx + 1, cutsceneId);
    }, effectiveDurationMs);
  };

  useEffect(() => {
    if (!activeCutscene) {
      stopTimer();
      storySpeakerRef.clips = {};
      actorMoodsRef.current = {};
      setShot(null);
      return;
    }
    const list = buildShots(activeCutscene);
    shotsRef.current = list;
    playShot(0, activeCutscene);
    return () => {
      stopTimer();
      storySpeakerRef.clips = {};
    };
  }, [activeCutscene]);

  useEffect(() => {
    if (!activeCutscene) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.repeat) return;
      if (e.code === 'Space' || e.code === 'Enter') {
        e.preventDefault();
        if (performance.now() - shotStartedAtRef.current < 650) return;
        playShot(idxRef.current + 1, activeCutscene, true);
      } else if (e.code === 'Escape') {
        e.preventDefault();
        finishCutscene(activeCutscene);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [activeCutscene]);

  if (!activeCutscene || !shot) return null;

  if (!shot.text) {
    return (
      <div
        className={`pointer-events-none fixed inset-0 z-44 bg-[#0a0f1c] transition-opacity duration-350 ${
          cutFade ? 'opacity-85' : 'opacity-0'
        }`}
      />
    );
  }

  return (
    <>
      <div
        className={`pointer-events-none fixed inset-0 z-44 bg-[#0a0f1c] transition-opacity duration-350 ${
          cutFade ? 'opacity-85' : 'opacity-0'
        }`}
      />
      <div
        className={`fixed inset-0 z-45 flex cursor-pointer flex-col items-center justify-end select-none ${
          isMobile ? 'gap-1 px-3 pb-2' : 'gap-2 px-4 pb-4'
        }`}
        onPointerDown={(e) => e.stopPropagation()}
        onClick={() => {
          if (performance.now() - shotStartedAtRef.current < 650) return;
          playShot(idxRef.current + 1, activeCutscene, true);
        }}
      >
        <div
          className={`ht-subtitle-bar text-center ${
            isMobile ? 'max-w-xl px-3 py-1.5' : 'max-w-3xl px-5 py-3.5'
          }`}
        >
          <p
            className={`line-clamp-2 font-semibold leading-snug text-[var(--ht-ink-light)] ${
              isMobile ? 'text-[13px]' : 'text-base sm:text-xl'
            }`}
          >
            {shot.speaker && (
              <span className="mr-2 font-bold text-[var(--ht-lantern)]">{shot.speaker}:</span>
            )}
            {shot.text}
          </p>
        </div>
        <p
          className={`font-medium tracking-wide text-[var(--ht-ink-muted-light)]/90 ${
            isMobile ? 'text-[10px]' : 'text-xs'
          }`}
          style={{ textShadow: '0 1px 4px rgba(0, 0, 0, 0.9)' }}
        >
          {isMobile ? 'Chạm màn hình để tiếp tục' : 'Nhấn Space hoặc click chuột để tiếp tục · Esc để bỏ qua'}
        </p>
      </div>
    </>
  );
}
