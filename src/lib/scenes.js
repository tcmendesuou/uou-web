// src/lib/scenes.js
// Biblioteca de CENAS do criador (imagens que entram na live no lugar da tela compartilhada).
// Arquivos ficam no Storage em live_scenes/<uid>/<arquivo>; o nome da cena vai nos metadados.
// Não usa Firestore (nenhuma regra nova de banco).
import { ref, uploadBytes, listAll, getMetadata, getDownloadURL, deleteObject, updateMetadata } from 'firebase/storage';
import { storage } from '../firebase';

export const MAX_SCENE_MB = 10;

export async function listScenes(uid) {
  const res = await listAll(ref(storage, `live_scenes/${uid}`));
  const items = await Promise.all(
    res.items.map(async (r) => {
      try {
        const [meta, url] = await Promise.all([getMetadata(r), getDownloadURL(r)]);
        return {
          id: r.name,
          path: r.fullPath,
          name: meta.customMetadata?.name || r.name,
          url,
          createdAt: meta.timeCreated || '',
        };
      } catch {
        return null;
      }
    })
  );
  return items.filter(Boolean).sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
}

export async function uploadScene(uid, file, name) {
  if (!file.type.startsWith('image/')) throw new Error('Por enquanto só imagens (JPG, PNG, WebP).');
  if (file.size > MAX_SCENE_MB * 1024 * 1024) throw new Error(`A imagem passa de ${MAX_SCENE_MB} MB.`);
  const ext = (file.name.split('.').pop() || 'jpg').toLowerCase().replace(/[^a-z0-9]/g, '');
  const fileName = `${Date.now()}.${ext || 'jpg'}`;
  await uploadBytes(ref(storage, `live_scenes/${uid}/${fileName}`), file, {
    contentType: file.type,
    customMetadata: { name: (name || file.name).slice(0, 60) },
  });
}

export async function renameScene(scene, name) {
  await updateMetadata(ref(storage, scene.path), { customMetadata: { name: name.slice(0, 60) } });
}

export async function deleteScene(scene) {
  await deleteObject(ref(storage, scene.path));
}

/**
 * Transforma uma imagem em um MediaStream (canvas 1280x720, imagem centralizada sem cortar).
 * Redesenha a cada 200 ms para o vídeo não "congelar" no servidor.
 * Retorna { stream, stop }. Rejeita se a imagem não carregar (ex.: CORS do Storage).
 */
export function sceneToStream(url) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onerror = () => reject(new Error('Não foi possível carregar a imagem da cena.'));
    img.onload = () => {
      try {
        const W = 1280;
        const H = 720;
        const canvas = document.createElement('canvas');
        canvas.width = W;
        canvas.height = H;
        const ctx = canvas.getContext('2d');
        const draw = () => {
          ctx.fillStyle = '#000';
          ctx.fillRect(0, 0, W, H);
          const k = Math.min(W / img.width, H / img.height);
          const w = img.width * k;
          const h = img.height * k;
          ctx.drawImage(img, (W - w) / 2, (H - h) / 2, w, h);
        };
        draw();
        const timer = setInterval(draw, 200);
        const stream = canvas.captureStream(5);
        resolve({
          stream,
          stop: () => {
            clearInterval(timer);
            stream.getTracks().forEach((t) => t.stop());
          },
        });
      } catch (e) {
        reject(e);
      }
    };
    img.src = url;
  });
}
