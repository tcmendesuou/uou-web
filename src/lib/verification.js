// src/lib/verification.js
// Selo de verificado — mesma regra do app (utils/verification.js).
// O admin escreve users/{uid}.verification.status; só 'approved' mostra o selo.
export const isVerifiedUser = (user) =>
  user?.verification?.status === 'approved' || user?.isVerified === true;
