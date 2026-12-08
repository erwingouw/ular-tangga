'use strict';

/**
 * 20 distinct, high-contrast colors for up to 20 simultaneous players.
 */
const PLAYER_COLORS = [
  '#22d3ee', // 1. Cyan
  '#f59e0b', // 2. Amber
  '#f43f5e', // 3. Rose
  '#10b981', // 4. Emerald
  '#a855f7', // 5. Purple
  '#3b82f6', // 6. Blue
  '#ef4444', // 7. Red
  '#84cc16', // 8. Lime
  '#ec4899', // 9. Pink
  '#14b8a6', // 10. Teal
  '#f97316', // 11. Orange
  '#6366f1', // 12. Indigo
  '#eab308', // 13. Yellow
  '#06b6d4', // 14. Sky-Cyan
  '#d946ef', // 15. Fuchsia
  '#34d399', // 16. Mint
  '#fb7185', // 17. Coral
  '#60a5fa', // 18. Light Blue
  '#c084fc', // 19. Lavender
  '#fde047', // 20. Gold
];

function getColorForSeat(seatNumber) {
  const index = ((Number(seatNumber) || 1) - 1) % PLAYER_COLORS.length;
  return PLAYER_COLORS[index];
}

module.exports = {
  PLAYER_COLORS,
  getColorForSeat,
};
