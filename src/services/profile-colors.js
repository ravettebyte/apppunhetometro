'use strict';

const PROFILE_COLOR_PRESETS = [
  '#ff168d', '#ff4d9d', '#ff6fb5', '#ff85b8', '#f06292', '#e74690',
  '#c2185b', '#b80f63', '#ff6b81', '#ff8a65', '#f4511e', '#fb8c00',
  '#fbc02d', '#c0ca33', '#7cb342', '#43a047', '#00897b', '#00acc1',
  '#039be5', '#1e88e5', '#3949ab', '#5e35b1', '#8e24aa', '#d94fd0'
];

const relevantMembership = membership =>
  membership.status === 'active' || membership.status === 'invited';

function hslToHex(hue, saturation, lightness) {
  const h = hue / 360;
  const s = saturation / 100;
  const l = lightness / 100;
  const amplitude = s * Math.min(l, 1 - l);
  const channel = offset => {
    const position = (offset + h * 12) % 12;
    const value = l - amplitude * Math.max(-1, Math.min(position - 3, 9 - position, 1));
    return Math.round(value * 255).toString(16).padStart(2, '0');
  };
  return `#${channel(0)}${channel(8)}${channel(4)}`;
}

function normalizeColor(color) {
  return typeof color === 'string' ? color.toLowerCase() : '';
}

function isHexColor(color) {
  return /^#[\da-f]{6}$/.test(color);
}

function firstAvailableColor(usedColors) {
  for (const color of PROFILE_COLOR_PRESETS) {
    if (!usedColors.has(color)) return color;
  }
  for (const lightness of [42, 52, 62]) {
    for (let hue = 0; hue < 360; hue += 1) {
      const color = hslToHex(hue, 78, lightness);
      if (!usedColors.has(color)) return color;
    }
  }
  for (let value = 1; value <= 0xffffff; value += 1) {
    const color = `#${value.toString(16).padStart(6, '0')}`;
    if (!usedColors.has(color)) return color;
  }
  throw new Error('Não foi possível encontrar uma cor exclusiva para o perfil.');
}

function isProfileColorInUse(state, userId, color) {
  const groupIds = new Set(state.groupMembers
    .filter(item => item.userId === userId && relevantMembership(item))
    .map(item => item.groupId));
  if (!groupIds.size) return false;
  const peerIds = new Set(state.groupMembers
    .filter(item => groupIds.has(item.groupId) && relevantMembership(item) && item.userId !== userId)
    .map(item => item.userId));
  const normalizedColor = color.toLowerCase();
  return state.profiles.some(profile =>
    peerIds.has(profile.userId) && normalizeColor(profile.color) === normalizedColor
  );
}

function nextAvailableProfileColor(state, groupId) {
  const memberIds = new Set(state.groupMembers
    .filter(item => item.groupId === groupId && relevantMembership(item))
    .map(item => item.userId));
  const usedColors = new Set(state.profiles
    .filter(profile => memberIds.has(profile.userId))
    .map(profile => normalizeColor(profile.color))
    .filter(isHexColor));
  return firstAvailableColor(usedColors);
}

function normalizeProfileColors(state) {
  const updatedAt = new Date().toISOString();
  const memberships = state.groupMembers
    .filter(relevantMembership)
    .sort((left, right) =>
      String(left.joinedAt || '').localeCompare(String(right.joinedAt || '')) ||
      left.userId.localeCompare(right.userId)
    );
  const processedUserIds = new Set();

  for (const membership of memberships) {
    const userId = membership.userId;
    if (processedUserIds.has(userId)) continue;
    processedUserIds.add(userId);

    const profile = state.profiles.find(item => item.userId === userId);
    if (!profile) continue;
    const groupIds = new Set(memberships
      .filter(item => item.userId === userId)
      .map(item => item.groupId));
    const peerIds = new Set(memberships
      .filter(item => groupIds.has(item.groupId) && item.userId !== userId && processedUserIds.has(item.userId))
      .map(item => item.userId));
    const usedColors = new Set(state.profiles
      .filter(item => peerIds.has(item.userId))
      .map(item => normalizeColor(item.color))
      .filter(isHexColor));
    const storedColor = normalizeColor(profile.color);
    const currentColor = isHexColor(storedColor) ? storedColor : '';

    if (!currentColor || usedColors.has(currentColor)) {
      profile.color = firstAvailableColor(usedColors);
      profile.updatedAt = updatedAt;
    } else if (profile.color !== currentColor) {
      profile.color = currentColor;
      profile.updatedAt = updatedAt;
    }
  }
}

module.exports = {
  PROFILE_COLOR_PRESETS,
  isProfileColorInUse,
  nextAvailableProfileColor,
  normalizeProfileColors
};
