import { authProvider } from "../src/lib/auth";
import { loadAdminAccess, loadGalleryScanQueue, saveGalleryScanRecord } from "../src/lib/firestore";
import { pendingGalleryScans } from "../src/lib/galleryScan";
import type { GalleryTag } from "../src/lib/gallery";

const token = document.querySelector<HTMLMetaElement>('meta[name="scan-token"]')!.content;
const mode = document.querySelector<HTMLMetaElement>('meta[name="scan-mode"]')!.content === "codex" ? "codex" : "ollama";
const status = document.querySelector("#status")!;
const login = document.querySelector<HTMLButtonElement>("#login")!;
const logout = document.querySelector<HTMLButtonElement>("#logout")!;
const retry = document.querySelector<HTMLButtonElement>("#retry")!;
const close = document.querySelector<HTMLButtonElement>("#close")!;
const progress = document.querySelector<HTMLProgressElement>("#progress")!;
const errors = document.querySelector("#errors")!;
document.querySelector("#mode")!.textContent = mode === "ollama"
  ? "Yerel mod · Gemma 3 4B · Ollama"
  : "Codex modu · Önizlemeler OpenAI’ye gönderilir ve ChatGPT planının Codex kullanım hakkından düşer.";
let scanning = false;
let currentUid: string | null = null;
let startedFor: string | null = null;

async function request(action: string, body?: unknown) {
  const response = await fetch(`/__gallery_scan/${action}`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Gallery-Scan-Token": token },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || "Tarama isteği işlenemedi.");
  return data;
}
const showError = (error: unknown) => {
  const message = error instanceof Error ? error.message : "Bilinmeyen hata.";
  status.textContent = /missing or insufficient permissions|permission.denied/i.test(message)
    ? "Öneri koleksiyonuna erişilemiyor. Yönetici hesabını ve güncel Firestore kurallarının yayınlandığını kontrol et."
    : message;
};

async function scan(uid: string) {
  if (scanning) return;
  scanning = true;
  retry.hidden = true;
  close.disabled = true;
  logout.disabled = true;
  errors.replaceChildren();
  progress.hidden = true;
  try {
    status.textContent = "Yeni galeri görselleri bulunuyor…";
    const queue = await loadGalleryScanQueue();
    const pending = pendingGalleryScans(queue.images, queue.processed);
    if (pending.length === 0) {
      status.textContent = "Taranacak yeni galeri görseli yok.";
      return;
    }
    status.textContent = `${pending.length} yeni görsel bulundu. Model hazırlanıyor…`;
    await request("prepare");
    progress.hidden = false;
    progress.value = 0;
    progress.max = pending.length;
    let done = 0;
    let suggested = 0;
    let failed = 0;
    for (const image of pending) {
      if (currentUid !== uid) throw new Error("Yönetici oturumu değişti.");
      status.textContent = `${progress.value + 1}/${pending.length} · ${image.label || image.id}`;
      let tags: GalleryTag[];
      try {
        const result = await request("analyze", {
          image: { url: image.url, thumbUrl: image.thumbUrl, tags: image.tags },
          catalog: queue.tags,
        });
        tags = result.tags;
      } catch (error) {
        const message = error instanceof Error ? error.message : "Analiz başarısız.";
        if (/usage limit|Codex analysis failed/i.test(message)) {
          throw new Error(`${done} görsel kaydedildi. ${message}`);
        }
        const item = document.createElement("li");
        item.textContent = `${image.label || image.id} · ${message}`;
        errors.append(item);
        failed++;
        progress.value++;
        continue;
      }
      if (currentUid !== uid) throw new Error("Yönetici oturumu değişti.");
      if (await saveGalleryScanRecord(image.id, {
        imageUrl: image.url, tags, provider: mode, analyzedAt: Date.now(),
      })) {
        done++;
        suggested += tags.length;
      }
      progress.value++;
    }
    status.textContent = `Tamamlandı. ${done} görsel işlendi, ${suggested} etiket önerisi kaydedildi.${failed ? ` ${failed} görsel bir sonraki çalıştırmada yeniden denenebilir.` : ""}`;
  } catch (error) {
    showError(error);
  } finally {
    scanning = false;
    retry.hidden = !currentUid;
    logout.disabled = false;
    close.disabled = false;
  }
}

authProvider.onAuthChange(async state => {
  currentUid = state.uid;
  login.hidden = !!state.uid;
  logout.hidden = !state.uid;
  if (!state.uid) {
    startedFor = null;
    retry.hidden = true;
    status.textContent = "İlk çalıştırmada Firebase yönetici hesabınla giriş yap.";
    return;
  }
  if (startedFor === state.uid) return;
  startedFor = state.uid;
  try {
    const access = await loadAdminAccess(state.uid);
    if (currentUid !== state.uid) return;
    if (!access.isAdmin) {
      status.textContent = "Bu hesap galeri yöneticisi değil. Yönetici hesabına geç.";
      return;
    }
    await scan(state.uid);
  } catch (error) { showError(error); }
});
login.onclick = async () => {
  login.disabled = true;
  try { await authProvider.signInWithGoogle(); }
  catch (error) {
    if ((error as { code?: string }).code === "auth/unauthorized-domain") {
      status.textContent = "Firebase Authentication → Settings → Authorized domains listesine localhost eklenmeli.";
    } else showError(error);
  } finally { login.disabled = false; }
};
logout.onclick = () => void authProvider.signOut().catch(showError);
retry.onclick = () => { if (currentUid) void scan(currentUid); };
close.onclick = async () => {
  try {
    await request("close");
    status.textContent = "Tarayıcı durduruldu. Bu sekmeyi kapatabilirsin.";
    login.disabled = logout.disabled = retry.disabled = close.disabled = true;
  } catch (error) { showError(error); }
};
