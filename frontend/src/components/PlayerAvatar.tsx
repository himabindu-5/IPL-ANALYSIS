import React, { useState } from 'react';
import playerImagesRaw from '../data/playerImages.json';

export type PlayerImageStatus = 'verified' | 'unavailable' | 'ambiguous' | 'needs_review';

export interface PlayerImageEntry {
  player_id: string;
  full_name: string;
  display_name?: string;
  image_url: string | null;
  wikipedia_url: string | null;
  source_file_url: string | null;
  photographer: string | null;
  license: string | null;
  license_url: string | null;
  attribution: string | null;
  verification_status: PlayerImageStatus;
}

const playerImages = playerImagesRaw as Record<string, PlayerImageEntry>;

export function getPlayerImageEntry(playerId?: string | null): PlayerImageEntry | null {
  if (!playerId) return null;
  return playerImages[playerId] || null;
}

interface PlayerAvatarProps {
  playerId: string;
  name: string;
  size?: 'card' | 'modal';
}

export const PlayerAvatar: React.FC<PlayerAvatarProps> = ({ playerId, name, size = 'card' }) => {
  const entry = getPlayerImageEntry(playerId);
  const [failedUrl, setFailedUrl] = useState<string | null>(null);

  const imageUrl =
    entry?.verification_status === 'verified' && entry.image_url && entry.image_url !== failedUrl
      ? entry.image_url
      : null;

  const dimensions = size === 'modal' ? 'w-16 h-16 sm:w-20 sm:h-20' : 'w-12 h-12';
  const radius = size === 'modal' ? 'rounded-2xl' : 'rounded-2xl';
  const textSize = size === 'modal' ? 'text-2xl' : 'text-sm';
  const initial = (name || '?').trim().charAt(0).toUpperCase() || '?';

  if (imageUrl) {
    return (
      <div
        className={`${dimensions} ${radius} bg-gradient-to-tr from-[#FB542B] to-[#434FCF] p-[2px] shrink-0 overflow-hidden`}
      >
        <img
          src={imageUrl}
          alt={entry?.full_name || name}
          loading="lazy"
          decoding="async"
          referrerPolicy="no-referrer"
          onError={() => setFailedUrl(imageUrl)}
          className={`w-full h-full object-cover object-top bg-slate-900 ${size === 'modal' ? 'rounded-[14px]' : 'rounded-[14px]'}`}
        />
      </div>
    );
  }

  return (
    <div className={`${dimensions} ${radius} bg-gradient-to-tr from-[#FB542B] to-[#434FCF] p-[2px] shrink-0`}>
      <div
        className={`w-full h-full bg-slate-900 rounded-[14px] flex items-center justify-center text-white font-black ${textSize}`}
        aria-label={`${name} avatar`}
      >
        {initial}
      </div>
    </div>
  );
};
