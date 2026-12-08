'use strict';

/**
 * Interactive 30-Tile LAN Board Race Controller
 * - Serpentine grid 1..30 + START (0) staging zone
 * - Supports up to 20 simultaneous visible tokens per tile
 * - Step-by-step hop animation driven strictly by authoritative server events
 * - Safe textContent rendering (XSS-safe)
 */
window.LBRBoardGame = (() => {
  const BOARD_SIZE = 30;
  const DICE_PIPS_MAP = {
    1: [4],
    2: [0, 8],
    3: [0, 4, 8],
    4: [0, 2, 6, 8],
    5: [0, 2, 4, 6, 8],
    6: [0, 2, 3, 5, 6, 8],
  };

  let state = {
    roomCode: '',
    room: null,
    myUserId: Number(window.LBR?.config?.user?.id || 0),
    animatingPositions: new Map(), // userId -> temporary animated tile
    rollingInFlight: false,
    graceTimerInterval: null,
    lastWinnerShownId: null,
  };

  function getEl(id) {
    return document.getElementById(id);
  }

  /**
   * Build the 30-tile serpentine order (5 rows x 6 cols):
   * Row 0: 1 -> 6
   * Row 1: 12 <- 7
   * Row 2: 13 -> 18
   * Row 3: 24 <- 19
   * Row 4: 25 -> 30 (FINISH)
   */
  function buildSerpentineTiles() {
    const grid = getEl('boardGrid');
    if (!grid) return;
    grid.innerHTML = '';

    for (let row = 0; row < 5; row += 1) {
      const start = row * 6 + 1;
      const nums = [];
      for (let c = 0; c < 6; c += 1) {
        nums.push(start + c);
      }
      if (row % 2 === 1) {
        nums.reverse();
      }

      nums.forEach((tileNum, colIdx) => {
        const tile = document.createElement('div');
        tile.className = 'board-tile';
        tile.dataset.tile = String(tileNum);

        if (tileNum === BOARD_SIZE) {
          tile.classList.add('tile-finish');
        } else if (tileNum % 5 === 0) {
          tile.classList.add('tile-milestone');
        }

        const head = document.createElement('div');
        head.className = 'tile-head';

        const numSpan = document.createElement('span');
        numSpan.className = 'tile-num';
        numSpan.textContent = tileNum === BOARD_SIZE ? `🏁 ${tileNum}` : String(tileNum);

        const dirSpan = document.createElement('span');
        dirSpan.className = 'tile-dir';
        if (tileNum === BOARD_SIZE) {
          dirSpan.textContent = 'FINISH';
        } else if (row % 2 === 0) {
          dirSpan.textContent = colIdx === 5 ? '↓' : '→';
        } else {
          dirSpan.textContent = colIdx === 0 ? '↓' : '←';
        }

        head.appendChild(numSpan);
        head.appendChild(dirSpan);

        const tokensWrap = document.createElement('div');
        tokensWrap.className = 'tile-tokens';
        tokensWrap.id = `tileTokens_${tileNum}`;

        tile.appendChild(head);
        tile.appendChild(tokensWrap);
        grid.appendChild(tile);
      });
    }
  }

  function renderDiceFace(value, rolling = false) {
    const box = getEl('diceBox');
    if (!box) return;
    box.classList.toggle('rolling', Boolean(rolling));
    const pips = box.querySelectorAll('.dice-pip');
    if (pips.length !== 9) {
      box.innerHTML = '';
      for (let i = 0; i < 9; i += 1) {
        const pip = document.createElement('span');
        pip.className = 'dice-pip';
        box.appendChild(pip);
      }
    }
    const active = new Set(DICE_PIPS_MAP[value] || DICE_PIPS_MAP[1]);
    box.querySelectorAll('.dice-pip').forEach((pip, idx) => {
      pip.classList.toggle('on', active.has(idx));
    });
  }

  function createTokenElement(player, currentTurnUserId) {
    const chip = document.createElement('span');
    chip.className = 'player-token';
    chip.style.backgroundColor = player.playerColor;
    chip.textContent = String(player.seatNumber);

    const posLabel = player.position === 0 ? 'START' : `Petak ${player.position}`;
    const statusLabel = player.connectionStatus === 'ONLINE' ? 'Online' : 'Offline';
    chip.title = `#${player.seatNumber} ${player.username} • ${posLabel} (${statusLabel})`;

    if (player.userId === state.myUserId) {
      chip.classList.add('is-me');
    }
    if (currentTurnUserId && player.userId === currentTurnUserId) {
      chip.classList.add('is-current-turn');
    }
    if (player.connectionStatus !== 'ONLINE') {
      chip.classList.add('is-offline');
    }
    return chip;
  }

  function renderBoardTokens() {
    if (!state.room) return;
    const currentTurnId = state.room.gameSession?.status === 'PLAYING'
      ? state.room.gameSession.currentTurnUserId
      : null;

    // Clear all tile token containers (0..30)
    const startWrap = getEl('tileTokens_0');
    if (startWrap) startWrap.innerHTML = '';
    for (let t = 1; t <= BOARD_SIZE; t += 1) {
      const wrap = getEl(`tileTokens_${t}`);
      if (wrap) wrap.innerHTML = '';
    }

    const sorted = state.room.players.slice().sort((a, b) => a.seatNumber - b.seatNumber);
    for (const p of sorted) {
      const displayPos = state.animatingPositions.has(p.userId)
        ? state.animatingPositions.get(p.userId)
        : Number(p.position || 0);
      const clampedPos = Math.max(0, Math.min(BOARD_SIZE, displayPos));
      const container = getEl(`tileTokens_${clampedPos}`);
      if (container) {
        container.appendChild(createTokenElement(p, currentTurnId));
      }
    }
  }

  function renderRoster() {
    const list = getEl('playerRosterList');
    if (!list || !state.room) return;
    list.innerHTML = '';

    const currentTurnId = state.room.gameSession?.status === 'PLAYING'
      ? state.room.gameSession.currentTurnUserId
      : null;

    const sorted = state.room.players
      .slice()
      .sort((a, b) => {
        if (state.room.status === 'WAITING') return a.seatNumber - b.seatNumber;
        return b.position - a.position || a.seatNumber - b.seatNumber;
      });

    for (const p of sorted) {
      const row = document.createElement('div');
      row.className = 'roster-row';
      if (currentTurnId === p.userId) {
        row.classList.add('is-turn');
      }

      const left = document.createElement('div');
      left.style.display = 'flex';
      left.style.alignItems = 'center';
      left.style.gap = '0.55rem';
      left.style.minWidth = '0';

      const dot = document.createElement('span');
      dot.className = 'seat-swatch';
      dot.style.backgroundColor = p.playerColor;

      const nameWrap = document.createElement('div');
      nameWrap.style.minWidth = '0';

      const nameLine = document.createElement('div');
      nameLine.style.fontWeight = '700';
      nameLine.style.whiteSpace = 'nowrap';
      nameLine.style.overflow = 'hidden';
      nameLine.style.textOverflow = 'ellipsis';
      nameLine.textContent = `#${p.seatNumber} ${p.username}` + (p.userId === state.myUserId ? ' (Anda)' : '');

      const subLine = document.createElement('div');
      subLine.style.fontSize = '0.72rem';
      subLine.style.color = 'var(--text-secondary)';
      const tags = [];
      if (p.isHost) tags.push('👑 Host');
      tags.push(p.connectionStatus === 'ONLINE' ? '● Online' : '○ Offline');
      if (currentTurnId === p.userId) tags.push('🎯 Giliran');
      subLine.textContent = tags.join(' • ');

      nameWrap.appendChild(nameLine);
      nameWrap.appendChild(subLine);
      left.appendChild(dot);
      left.appendChild(nameWrap);

      const right = document.createElement('div');
      right.style.display = 'flex';
      right.style.alignItems = 'center';
      right.style.gap = '0.5rem';
      right.style.flexShrink = '0';

      const posSpan = document.createElement('span');
      posSpan.style.fontWeight = '800';
      posSpan.style.fontSize = '0.82rem';
      posSpan.textContent = `${p.position}/${BOARD_SIZE}`;

      const bar = document.createElement('div');
      bar.className = 'roster-progress';
      const fill = document.createElement('span');
      fill.style.width = `${Math.round((p.position / BOARD_SIZE) * 100)}%`;
      fill.style.backgroundColor = p.playerColor;
      bar.appendChild(fill);

      right.appendChild(posSpan);
      right.appendChild(bar);
      row.appendChild(left);
      row.appendChild(right);
      list.appendChild(row);
    }

    const countBadge = getEl('roomPlayerCountBadge');
    if (countBadge) {
      countBadge.textContent = `${state.room.players.length} / ${state.room.maxPlayers} Pemain`;
    }
  }

  function renderTurnAndControls() {
    const room = state.room;
    if (!room) return;

    const banner = getEl('turnBanner');
    const titleEl = getEl('turnStatusTitle');
    const subEl = getEl('turnStatusSub');
    const rollBtn = getEl('rollDiceBtn');
    const startBtn = getEl('startGameFromBoardBtn');
    const roomStatusBadge = getEl('roomStatusBadge');
    const roomNameEl = getEl('roomNameTitle');

    if (roomNameEl) roomNameEl.textContent = room.roomName;
    if (roomStatusBadge) {
      roomStatusBadge.textContent = room.status;
      roomStatusBadge.className = 'badge ' + (
        room.status === 'WAITING' ? 'badge-waiting' :
        room.status === 'PLAYING' ? 'badge-playing' : 'badge-finished'
      );
    }

    const isHost = room.hostUserId === state.myUserId;
    if (startBtn) {
      startBtn.style.display = (room.status === 'WAITING' && isHost) ? 'inline-flex' : 'none';
      startBtn.disabled = room.players.length < 2;
    }

    if (room.status === 'WAITING') {
      banner?.classList.remove('is-my-turn');
      if (titleEl) titleEl.textContent = 'Menunggu Host Memulai Permainan';
      if (subEl) {
        subEl.textContent = isHost
          ? (room.players.length >= 2 ? 'Minimal 2 pemain terpenuhi. Anda dapat memulai sekarang.' : 'Menunggu minimal 2 pemain bergabung.')
          : 'Menunggu host menekan tombol Mulai Permainan.';
      }
      if (rollBtn) {
        rollBtn.disabled = true;
        rollBtn.textContent = 'Menunggu Mulai...';
      }
      stopGraceCountdown();
      return;
    }

    if (room.status === 'FINISHED') {
      banner?.classList.remove('is-my-turn');
      const winner = room.players.find((p) => p.userId === room.gameSession?.winnerUserId);
      if (titleEl) titleEl.textContent = winner ? `🏆 Pemenang: ${winner.username}` : 'Permainan Selesai';
      if (subEl) subEl.textContent = `Pertandingan selesai pada giliran ke-${room.gameSession?.turnNumber || 1}.`;
      if (rollBtn) {
        rollBtn.disabled = true;
        rollBtn.textContent = 'Game Selesai';
      }
      stopGraceCountdown();
      if (winner && state.lastWinnerShownId !== room.gameSession?.id) {
        state.lastWinnerShownId = room.gameSession?.id;
        showVictoryModal(winner.username, room.gameSession?.turnNumber || 1);
      }
      return;
    }

    // PLAYING
    const currentTurnId = room.gameSession?.currentTurnUserId;
    const currentPlayer = room.players.find((p) => p.userId === currentTurnId);
    const isMyTurn = currentTurnId === state.myUserId;

    banner?.classList.toggle('is-my-turn', isMyTurn);
    if (titleEl) {
      titleEl.textContent = isMyTurn
        ? '🎯 GILIRAN ANDA! Lempar Dadu Sekarang'
        : `Giliran: ${currentPlayer ? currentPlayer.username : 'Pemain'}`;
    }

    if (subEl) {
      if (room.gameSession?.turnGraceEndsAt) {
        startGraceCountdown(room.gameSession.turnGraceEndsAt, currentPlayer?.username || 'Pemain');
      } else {
        stopGraceCountdown();
        subEl.textContent = `Giliran #${room.gameSession?.turnNumber || 1} • Petak target: 30 (FINISH)`;
      }
    }

    if (rollBtn) {
      rollBtn.disabled = !isMyTurn || state.rollingInFlight;
      rollBtn.textContent = state.rollingInFlight
        ? 'Melempar...'
        : isMyTurn
        ? '🎲 Lempar Dadu'
        : `Menunggu ${currentPlayer?.username || '...'}`;
    }
  }

  function startGraceCountdown(endsAtMs, username) {
    stopGraceCountdown();
    const update = () => {
      const subEl = getEl('turnStatusSub');
      if (!subEl) return;
      const remainSec = Math.max(0, Math.ceil((endsAtMs - Date.now()) / 1000));
      subEl.textContent = `⚠ ${username} offline — giliran dilewati otomatis dalam ${remainSec} detik jika tidak kembali.`;
      if (remainSec <= 0) {
        stopGraceCountdown();
      }
    };
    update();
    state.graceTimerInterval = setInterval(update, 500);
  }

  function stopGraceCountdown() {
    if (state.graceTimerInterval) {
      clearInterval(state.graceTimerInterval);
      state.graceTimerInterval = null;
    }
  }

  function appendMoveLog(text, accentColor = null) {
    const feed = getEl('moveFeed');
    if (!feed) return;
    const item = document.createElement('div');
    item.className = 'move-feed-item';
    if (accentColor) {
      item.style.borderLeft = `3px solid ${accentColor}`;
    }
    item.textContent = text;
    feed.prepend(item);
    while (feed.children.length > 40) {
      feed.lastElementChild.remove();
    }
  }

  function appendChatMessage(msg, isSystem = false) {
    const box = getEl('chatMessages');
    if (!box) return;

    if (isSystem) {
      const sys = document.createElement('div');
      sys.className = 'chat-system';
      sys.textContent = msg;
      box.appendChild(sys);
    } else {
      const item = document.createElement('div');
      item.className = 'chat-item';

      const meta = document.createElement('div');
      meta.className = 'chat-item-meta';

      const author = document.createElement('span');
      author.className = 'chat-author';
      author.textContent = msg.username;

      const time = document.createElement('span');
      time.className = 'chat-time';
      time.textContent = window.LBR.formatTimeOnly(msg.createdAt);

      meta.appendChild(author);
      meta.appendChild(time);

      const body = document.createElement('div');
      body.textContent = msg.text;

      item.appendChild(meta);
      item.appendChild(body);
      box.appendChild(item);
    }

    while (box.children.length > 100) {
      box.firstElementChild.remove();
    }
    box.scrollTop = box.scrollHeight;
  }

  function renderChatHistory(messages) {
    const box = getEl('chatMessages');
    if (!box) return;
    box.innerHTML = '';
    if (!Array.isArray(messages) || messages.length === 0) {
      appendChatMessage('Belum ada pesan. Sapa pemain lain di room ini!', true);
      return;
    }
    for (const m of messages) {
      appendChatMessage(m, false);
    }
  }

  async function animateTokenMove(userId, fromPos, toPos) {
    const start = Number(fromPos);
    const end = Number(toPos);
    if (end <= start) {
      state.animatingPositions.delete(userId);
      renderBoardTokens();
      return;
    }

    for (let step = start + 1; step <= end; step += 1) {
      state.animatingPositions.set(userId, step);
      renderBoardTokens();
      window.LBRSound?.stepHop(step - start - 1);

      const tileEl = document.querySelector(`.board-tile[data-tile="${step}"]`);
      if (tileEl) {
        tileEl.classList.add('tile-highlight');
        setTimeout(() => tileEl.classList.remove('tile-highlight'), 260);
      }

      await new Promise((r) => setTimeout(r, 150));
    }

    state.animatingPositions.delete(userId);
    renderBoardTokens();
  }

  function showVictoryModal(winnerUsername, totalTurns) {
    const modal = getEl('victoryModal');
    const nameEl = getEl('victoryWinnerName');
    const infoEl = getEl('victoryInfoText');
    if (!modal || !nameEl || !infoEl) return;

    nameEl.textContent = winnerUsername;
    infoEl.textContent = `Mencapai petak FINISH (30) pada giliran ke-${totalTurns}! Hasil telah disimpan ke riwayat dan leaderboard.`;
    modal.classList.add('open');
    window.LBRSound?.victory();
  }

  function applyFullRoomState(room, chatHistory = null) {
    state.room = room;
    renderBoardTokens();
    renderRoster();
    renderTurnAndControls();
    if (Array.isArray(chatHistory)) {
      renderChatHistory(chatHistory);
    }
  }

  function bindSocketListeners() {
    const ws = window.LBRSocket;

    ws.on('status', ({ state: connState }) => {
      const banner = getEl('reconnectAlert');
      if (banner) {
        banner.style.display = connState === 'reconnecting' ? 'block' : 'none';
      }
      if (connState === 'connected' && state.roomCode) {
        ws.request('get_room_state', { roomCode: state.roomCode })
          .then((res) => {
            if (res.room) {
              applyFullRoomState(res.room, res.chatHistory);
            }
          })
          .catch(() => {});
      }
    });

    ws.on('player_joined', (ev) => {
      if (ev.roomCode !== state.roomCode || !ev.room) return;
      applyFullRoomState(ev.room);
      appendChatMessage(`${ev.player.username} bergabung ke dalam room.`, true);
    });

    ws.on('player_left', (ev) => {
      if (ev.roomCode !== state.roomCode || !ev.room) return;
      applyFullRoomState(ev.room);
      appendChatMessage(`${ev.username} keluar dari room.`, true);
    });

    ws.on('player_status', (ev) => {
      if (ev.roomCode !== state.roomCode || !state.room) return;
      const p = state.room.players.find((x) => x.userId === ev.userId);
      if (p) {
        p.connectionStatus = ev.connectionStatus;
        renderBoardTokens();
        renderRoster();
        appendChatMessage(
          `${ev.username} sekarang ${ev.connectionStatus === 'ONLINE' ? 'online' : 'offline'}.`,
          true
        );
      }
    });

    ws.on('host_changed', (ev) => {
      if (ev.roomCode !== state.roomCode || !state.room) return;
      state.room.hostUserId = ev.newHostUserId;
      for (const p of state.room.players) {
        p.isHost = p.userId === ev.newHostUserId;
      }
      renderRoster();
      renderTurnAndControls();
      appendChatMessage(`👑 Hak host dipindahkan ke ${ev.newHostUsername}.`, true);
      window.LBR.showToast(`Host baru: ${ev.newHostUsername}`, 'info');
    });

    ws.on('game_started', (ev) => {
      if (ev.roomCode !== state.roomCode || !ev.room) return;
      state.animatingPositions.clear();
      applyFullRoomState(ev.room);
      appendMoveLog(`🚀 Permainan dimulai! Giliran pertama: ${ev.firstTurnUsername}.`);
      appendChatMessage(`Permainan dimulai! Giliran pertama: ${ev.firstTurnUsername}.`, true);
      if (ev.firstTurnUserId === state.myUserId) {
        window.LBRSound?.yourTurn();
      }
    });

    ws.on('dice_rolled', (ev) => {
      if (ev.roomCode !== state.roomCode || !state.room) return;

      const player = state.room.players.find((p) => p.userId === ev.userId);
      if (player) {
        player.position = ev.newPosition;
      }
      if (state.room.gameSession) {
        state.room.gameSession.currentTurnUserId = ev.nextTurnUserId;
        state.room.gameSession.turnNumber = ev.nextTurnNumber;
        state.room.gameSession.turnGraceEndsAt = null;
      }

      renderDiceFace(ev.diceValue, false);
      const lastDiceLabel = getEl('lastDiceSummary');
      if (lastDiceLabel) {
        lastDiceLabel.textContent = `${ev.username} melempar angka ${ev.diceValue} (${ev.previousPosition} → ${ev.newPosition})`;
      }

      window.LBRSound?.diceRoll();
      appendMoveLog(
        `🎲 [Turn ${ev.turnNumber}] ${ev.username} mendapat ${ev.diceValue}: Petak ${ev.previousPosition} → ${ev.newPosition}`,
        ev.playerColor
      );

      animateTokenMove(ev.userId, ev.previousPosition, ev.newPosition);
      renderRoster();
      renderTurnAndControls();

      if (!ev.isWinner && ev.nextTurnUserId === state.myUserId) {
        window.LBRSound?.yourTurn();
      }
    });

    ws.on('turn_grace_started', (ev) => {
      if (ev.roomCode !== state.roomCode || !state.room?.gameSession) return;
      state.room.gameSession.turnGraceEndsAt = ev.graceEndsAt;
      renderTurnAndControls();
    });

    ws.on('turn_grace_cleared', (ev) => {
      if (ev.roomCode !== state.roomCode || !state.room?.gameSession) return;
      state.room.gameSession.turnGraceEndsAt = null;
      renderTurnAndControls();
    });

    ws.on('turn_skipped', (ev) => {
      if (ev.roomCode !== state.roomCode || !state.room?.gameSession) return;
      state.room.gameSession.currentTurnUserId = ev.nextTurnUserId;
      state.room.gameSession.turnNumber = ev.turnNumber;
      state.room.gameSession.turnGraceEndsAt = null;
      renderBoardTokens();
      renderRoster();
      renderTurnAndControls();
      appendMoveLog(`⏭ Giliran ${ev.skippedUsername} dilewati (offline). Giliran berikutnya: ${ev.nextTurnUsername}.`);
      if (ev.nextTurnUserId === state.myUserId) {
        window.LBRSound?.yourTurn();
      }
    });

    ws.on('game_finished', (ev) => {
      if (ev.roomCode !== state.roomCode || !ev.room) return;
      applyFullRoomState(ev.room);
      appendMoveLog(`🏆 ${ev.winnerUsername} memenangkan pertandingan!`);
      if (ev.reason) {
        appendChatMessage(ev.reason, true);
      }
    });

    ws.on('chat_message', (ev) => {
      if (ev.roomCode !== state.roomCode || !ev.message) return;
      appendChatMessage(ev.message, false);
      if (ev.message.userId !== state.myUserId) {
        window.LBRSound?.chat();
      }
    });
  }

  function bindUiEvents() {
    const rollBtn = getEl('rollDiceBtn');
    if (rollBtn) {
      rollBtn.addEventListener('click', async () => {
        if (!state.room || state.rollingInFlight) return;
        state.rollingInFlight = true;
        rollBtn.disabled = true;
        renderDiceFace(1, true);
        try {
          await window.LBRSocket.request('roll_dice', {
            roomCode: state.roomCode,
            turnNumber: state.room.gameSession?.turnNumber,
          });
        } catch (err) {
          renderDiceFace(1, false);
          window.LBR.showToast(err.message, 'error');
        } finally {
          state.rollingInFlight = false;
          renderTurnAndControls();
        }
      });
    }

    const startBtn = getEl('startGameFromBoardBtn');
    if (startBtn) {
      startBtn.addEventListener('click', async () => {
        startBtn.disabled = true;
        try {
          await window.LBRSocket.request('start_game', { roomCode: state.roomCode });
        } catch (err) {
          window.LBR.showToast(err.message, 'error');
          startBtn.disabled = false;
        }
      });
    }

    const leaveBtn = getEl('leaveRoomBtn');
    if (leaveBtn) {
      leaveBtn.addEventListener('click', async () => {
        const msg = state.room?.status === 'PLAYING'
          ? 'Permainan sedang berlangsung. Yakin ingin keluar dari room ini?'
          : 'Keluar dari room ini?';
        if (state.room?.status !== 'FINISHED' && !window.confirm(msg)) {
          return;
        }
        leaveBtn.disabled = true;
        try {
          await window.LBRSocket.request('leave_room', { roomCode: state.roomCode });
          window.location.href = window.LBR.urlFor('pages/lobby.php');
        } catch (err) {
          window.LBR.showToast(err.message, 'error');
          leaveBtn.disabled = false;
        }
      });
    }

    const chatForm = getEl('chatForm');
    const chatInput = getEl('chatInput');
    if (chatForm && chatInput) {
      chatForm.addEventListener('submit', async (e) => {
        e.preventDefault();
        const text = chatInput.value.trim();
        if (!text) return;
        chatInput.disabled = true;
        try {
          await window.LBRSocket.request('chat_message', {
            roomCode: state.roomCode,
            text,
          });
          chatInput.value = '';
        } catch (err) {
          window.LBR.showToast(err.message, 'error');
        } finally {
          chatInput.disabled = false;
          chatInput.focus();
        }
      });
    }

    const closeModalBtn = getEl('closeVictoryModalBtn');
    if (closeModalBtn) {
      closeModalBtn.addEventListener('click', () => {
        getEl('victoryModal')?.classList.remove('open');
      });
    }
  }

  async function init(roomCode) {
    state.roomCode = String(roomCode || '').trim().toUpperCase();
    buildSerpentineTiles();
    renderDiceFace(6, false);
    bindSocketListeners();
    bindUiEvents();

    try {
      await window.LBRSocket.connect();
      const res = await window.LBRSocket.request('join_room', { roomCode: state.roomCode });
      if (res.room) {
        applyFullRoomState(res.room, res.chatHistory);
      }
    } catch (err) {
      window.LBR.showToast(err.message, 'error', 6000);
      const titleEl = getEl('turnStatusTitle');
      if (titleEl) titleEl.textContent = err.message;
    }
  }

  return { init };
})();
