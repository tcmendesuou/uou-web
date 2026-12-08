import React from 'react';
import badge from '../assets/verified-badge.png';

// Selo de conta verificada, ao lado do nome. Quem decide SE aparece é
// lib/verification.js (isVerifiedUser); aqui é só aparência.
export default function VerifiedBadge({ size = 16, style }) {
  return (
    <img
      src={badge}
      alt="Conta verificada"
      title="Conta verificada"
      style={{ width: size, height: size, flexShrink: 0, ...style }}
    />
  );
}
