// src/components/LiveStage.jsx
// Vídeo da live (espectador e criador) + botões de controle do criador.
// Precisa estar dentro de <StreamVideo><StreamCall>.
import React, { useState, useSyncExternalStore } from 'react';
import {
  ParticipantView,
  useCallStateHooks,
  useCall,
  hasScreenShare,
  hasVideo,
  hasAudio,
} from '@stream-io/video-react-sdk';
import '@stream-io/video-react-sdk/dist/css/styles.css';
import {
  Mic, MicOff, Video, VideoOff, ScreenShare, ScreenShareOff, Radio, Square, X, VideoOff as NoVideo,
} from 'lucide-react';
import { micMixer } from '../lib/micMixer';

const GREEN = '#52fa35';

// A tela do SDK vem com tamanhos próprios; aqui forçamos a preencher o palco.
const STAGE_CSS = `
.uou-stage .str-video__participant-view { width:100%; height:100%; max-height:none; aspect-ratio:auto; background:#000; border-radius:0; }
.uou-stage .str-video__video { object-fit:contain; }
.uou-split .str-video__participant-view { width:100%; height:100%; aspect-ratio:auto; border-radius:0; }
.uou-split .str-video__video { object-fit:cover; }
.uou-split .str-video__participant-details, .uou-split .str-video__menu-container { display:none; }
.uou-pip .str-video__participant-view { width:100%; height:100%; aspect-ratio:auto; border-radius:10px; }
.uou-pip .str-video__video { object-fit:cover; }
.uou-stage .str-video__participant-details, .uou-pip .str-video__participant-details,
.uou-stage .str-video__menu-container, .uou-pip .str-video__menu-container { display:none; }
`;

export function LiveStage({ hostId, isHost = false, waitingText = 'Aguardando transmissão...', guestIds = [] }) {
  const { useParticipants } = useCallStateHooks();
  const participants = useParticipants();
  const host = participants.find((p) => p.userId === hostId);
  const guests = guestIds.map((id) => participants.find((p) => p.userId === id)).filter(Boolean);

  // Telas compartilhadas (do criador e dos convidados) ficam grandes; câmeras ficam numa faixa menor.
  const screens = [host, ...guests].filter((p) => p && hasScreenShare(p));
  const hostCamOn = !!host && hasVideo(host);

  const cams = [];
  if (host && (hostCamOn || screens.length === 0)) cams.push({ key: `${host.userId}-cam`, p: host, isHostTile: true });
  else if (!host && screens.length === 0) cams.push({ key: 'host-wait', p: null, isHostTile: true });
  guests.forEach((g) => cams.push({ key: `${g.userId}-cam`, p: g }));

  const camTile = (c, cover) => {
    const off = !c.p || (c.isHostTile && !hasVideo(c.p));
    return (
      <div key={c.key} className={cover ? 'uou-split' : undefined} style={styles.tile}>
        {off && c.isHostTile ? (
          <div style={styles.placeholder}>
            <NoVideo size={cover ? 40 : 56} color="rgba(255,255,255,0.3)" />
            <p style={styles.placeholderText}>
              {!c.p ? waitingText : isHost ? 'Sua câmera está desligada' : 'O criador está com a câmera desligada'}
            </p>
          </div>
        ) : (
          <ParticipantView participant={c.p} trackType="videoTrack" />
        )}
        {!c.isHostTile && (
          <span style={styles.guestName}>{!hasAudio(c.p) && <MicOff size={11} />} {c.p.name}</span>
        )}
      </div>
    );
  };

  // Sem tela compartilhada: câmeras divididas em partes iguais (como antes)
  if (screens.length === 0) {
    return (
      <div className="uou-stage" style={{ ...styles.stage, ...gridFor(cams.length) }}>
        <style>{STAGE_CSS}</style>
        {cams.map((c) => camTile(c, cams.length > 1))}
      </div>
    );
  }

  // Com tela(s): 1 tela = tela grande à esquerda + câmeras empilhadas à direita;
  // 2+ telas = telas lado a lado em cima + câmeras numa faixa embaixo.
  const oneScreen = screens.length === 1;
  const screenCols = oneScreen ? 1 : 2;
  return (
    <div className="uou-stage" style={{ ...styles.stage, ...styles.layout(oneScreen ? 'row' : 'column') }}>
      <style>{STAGE_CSS}</style>
      <div style={{ ...styles.screensArea, gridTemplateColumns: `repeat(${screenCols}, minmax(0, 1fr))`, gridAutoRows: 'minmax(0, 1fr)' }}>
        {screens.map((p) => (
          <div key={`${p.userId}-screen`} style={styles.tile}>
            <ParticipantView participant={p} trackType="screenShareTrack" />
            {p.userId !== hostId && <span style={styles.guestName}>Tela de {p.name}</span>}
          </div>
        ))}
      </div>
      {cams.length > 0 && (
        <div style={oneScreen ? styles.camsCol : styles.camsRow}>
          {cams.map((c) => camTile(c, true))}
        </div>
      )}
    </div>
  );
}

// Divide o palco em partes iguais: 1 = cheio, 2 = lado a lado, 3 = três colunas, 4 = quatro quadrantes
function gridFor(n) {
  if (n <= 1) return { display: 'block' };
  const cols = n === 4 ? 2 : n;
  return { display: 'grid', gap: 4, gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))`, gridAutoRows: n === 4 ? 'minmax(0, 1fr)' : '1fr' };
}

/** Botões do criador: microfone, câmera, compartilhar tela, ir ao vivo/encerrar. */
export function HostControls({ isBackstage, busy, onGoLive, onEnd, onCancel }) {
  const call = useCall();
  const { useMicrophoneState, useCameraState, useScreenShareState } = useCallStateHooks();
  const { isEnabled: micOn } = useMicrophoneState();
  const { isEnabled: camOn } = useCameraState();
  const { isEnabled: sharingOn } = useScreenShareState();
  const mixer = useSyncExternalStore(micMixer.subscribe, micMixer.getSnapshot);
  const micShown = mixer.active ? !mixer.muted : micOn; // com o mixer ativo, o mudo é do mixer
  const [shareError, setShareError] = useState('');

  const safe = async (fn, label) => {
    try {
      await fn();
    } catch (err) {
      console.error(`[live] ${label}:`, err);
    }
  };

  const toggleShare = async () => {
    if (!call) return;
    setShareError('');
    try {
      if (sharingOn) {
        await call.screenShare.disable();
      } else {
        // Jogos: sugere "Tela inteira" já selecionada no seletor do navegador (janela de jogo costuma sair preta)
        // e prioriza fluidez de movimento sobre nitidez.
        call.screenShare.setDefaultConstraints({ video: { displaySurface: 'monitor', frameRate: { ideal: 30 } } });
        call.screenShare.setSettings({ contentHint: 'motion' });
        call.screenShare.enableScreenShareAudio(); // inclui o áudio da aba/sistema, se o navegador oferecer
        await call.screenShare.enable();
      }
    } catch (err) {
      // fechar a janelinha de escolha do navegador não é erro de verdade
      if (err?.name !== 'NotAllowedError' && err?.name !== 'AbortError') {
        console.error('[live] compartilhar tela:', err);
        setShareError(`Não foi possível compartilhar a tela (${err?.name || 'erro'}${err?.message ? ': ' + err.message : ''}). Verifique a permissão do navegador.`);
      }
    }
  };

  return (
    <div style={styles.controlsWrap}>
      {shareError && <p style={styles.shareError}>{shareError}</p>}
      {!sharingOn && !shareError && (
        <p style={styles.shareTip}>Para jogos: escolha “Tela inteira” e selecione o monitor onde o jogo vai abrir. Dá para compartilhar antes de abrir o jogo.</p>
      )}
      <div style={styles.controls}>
        <button
          type="button"
          style={styles.round(!micShown)}
          onClick={() => (mixer.active ? micMixer.toggleMute() : safe(() => call.microphone.toggle(), 'microfone'))}
          title={micShown ? 'Desligar microfone' : 'Ligar microfone'}
        >
          {micShown ? <Mic size={22} /> : <MicOff size={22} />}
        </button>

        <button
          type="button"
          style={styles.round(!camOn)}
          onClick={() => safe(() => call.camera.toggle(), 'câmera')}
          title={camOn ? 'Desligar câmera' : 'Ligar câmera'}
        >
          {camOn ? <Video size={22} /> : <VideoOff size={22} />}
        </button>

        <button
          type="button"
          style={styles.shareBtn(sharingOn)}
          onClick={toggleShare}
          title={sharingOn ? 'Parar de compartilhar a tela' : 'Compartilhar a tela'}
        >
          {sharingOn ? <ScreenShareOff size={22} /> : <ScreenShare size={22} />}
          <span>{sharingOn ? 'Parar compartilhamento' : 'Compartilhar tela'}</span>
        </button>

        <div style={{ flex: 1 }} />

        {isBackstage && (
          <button type="button" style={styles.textBtn} onClick={onCancel} disabled={busy}>
            <X size={18} /> Cancelar
          </button>
        )}

        {isBackstage ? (
          <button type="button" style={styles.goLiveBtn(busy)} onClick={onGoLive} disabled={busy}>
            <Radio size={20} /> {busy ? 'Iniciando...' : 'Entrar ao vivo'}
          </button>
        ) : (
          <button type="button" style={styles.endBtn(busy)} onClick={onEnd} disabled={busy}>
            <Square size={18} fill="#fff" /> {busy ? 'Encerrando...' : 'Encerrar live'}
          </button>
        )}
      </div>
    </div>
  );
}

const styles = {
  stage: {
    position: 'relative',
    width: '100%',
    height: '100%',
    backgroundColor: '#000',
    borderRadius: 14,
    overflow: 'hidden',
  },
  placeholder: {
    width: '100%',
    height: '100%',
    display: 'flex',
    flexDirection: 'column',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 12,
  },
  placeholderText: { color: 'rgba(255,255,255,0.5)', fontSize: 14, margin: 0 },
  tile: { position: 'relative', width: '100%', height: '100%', minWidth: 0, minHeight: 0, overflow: 'hidden', backgroundColor: '#000' },
  guestName: {
    position: 'absolute', left: 6, bottom: 6, right: 6, zIndex: 3, display: 'flex', alignItems: 'center', gap: 4, color: '#fff', fontSize: 11, fontWeight: 700,
    textShadow: '0 1px 3px #000', overflow: 'hidden', whiteSpace: 'nowrap', textOverflow: 'ellipsis',
  },
  controlsWrap: { marginTop: 14 },
  shareError: { color: '#ff4444', fontSize: 12, margin: '0 0 8px 0' },
  layout: (dir) => ({ display: 'flex', flexDirection: dir, gap: 4 }),
  screensArea: { flex: 1, minWidth: 0, minHeight: 0, display: 'grid', gap: 4 },
  camsCol: { width: '24%', minWidth: 0, minHeight: 0, display: 'flex', flexDirection: 'column', gap: 4 },
  camsRow: { height: '28%', minWidth: 0, minHeight: 0, display: 'flex', flexDirection: 'row', gap: 4 },
  shareTip: { color: '#8a8a95', fontSize: 12, margin: '0 0 8px 0' },
  controls: { display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' },
  round: (off) => ({
    width: 46,
    height: 46,
    borderRadius: '50%',
    border: '1px solid #2a2a2a',
    backgroundColor: off ? '#3a1111' : '#1a1a1a',
    color: off ? '#ff6b6b' : '#f0f0f0',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    cursor: 'pointer',
  }),
  shareBtn: (on) => ({
    display: 'flex',
    alignItems: 'center',
    gap: 8,
    height: 46,
    padding: '0 16px',
    borderRadius: 23,
    border: on ? `1px solid ${GREEN}` : '1px solid #2a2a2a',
    backgroundColor: on ? 'rgba(82,250,53,0.12)' : '#1a1a1a',
    color: on ? GREEN : '#f0f0f0',
    fontSize: 14,
    fontWeight: 600,
    cursor: 'pointer',
    fontFamily: 'inherit',
  }),
  textBtn: {
    display: 'flex',
    alignItems: 'center',
    gap: 6,
    height: 46,
    padding: '0 14px',
    borderRadius: 12,
    border: '1px solid #2a2a2a',
    backgroundColor: 'transparent',
    color: '#bbb',
    fontSize: 14,
    fontWeight: 600,
    cursor: 'pointer',
    fontFamily: 'inherit',
  },
  goLiveBtn: (busy) => ({
    display: 'flex',
    alignItems: 'center',
    gap: 8,
    height: 46,
    padding: '0 22px',
    borderRadius: 12,
    border: busy ? '1px solid #1a1a1a' : `1px solid ${GREEN}`,
    backgroundColor: busy ? '#1a1a1a' : 'rgba(82, 250, 53, 0.1)',
    color: busy ? '#555' : GREEN,
    fontSize: 15,
    fontWeight: 800,
    cursor: busy ? 'default' : 'pointer',
    fontFamily: 'inherit',
  }),
  endBtn: (busy) => ({
    display: 'flex',
    alignItems: 'center',
    gap: 8,
    height: 46,
    padding: '0 22px',
    borderRadius: 12,
    border: 'none',
    backgroundColor: busy ? '#1a1a1a' : '#e5262b',
    color: '#fff',
    fontSize: 15,
    fontWeight: 800,
    cursor: busy ? 'default' : 'pointer',
    fontFamily: 'inherit',
  }),
};
