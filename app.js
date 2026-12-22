import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.5/firebase-app.js";
import {
  getAuth,
  onAuthStateChanged,
  signInWithEmailAndPassword,
  signOut
} from "https://www.gstatic.com/firebasejs/10.12.5/firebase-auth.js";
import {
  collection,
  doc,
  getFirestore,
  onSnapshot,
  serverTimestamp,
  setDoc,
  deleteDoc
} from "https://www.gstatic.com/firebasejs/10.12.5/firebase-firestore.js";
import {
  deleteObject,
  getDownloadURL,
  getStorage,
  ref,
  uploadBytes
} from "https://www.gstatic.com/firebasejs/10.12.5/firebase-storage.js";

const config = window.SHKAR_FIREBASE_CONFIG;
const grid = document.getElementById("modelsGrid");
const profileMessage = document.getElementById("adminProfileMsg");
const modelMessage = document.getElementById("addModelMsg");
const defaultProfile = { name: "شکار حەسەن", title: "خاوەنی کارگە", avatarUrl: "" };

let db;
let auth;
let storage;
let isAdmin = false;
let currentCat = "taqlm";
let currentOrderCategory = "taqlm";
let editingModelId = null;
let models = [];
let profile = { ...defaultProfile };
let retainedImages = [];
let retainedVideos = [];
let pendingAdminAvatar;
let previewUrls = [];
let stopAdminListener;

const modelFilesInput = document.getElementById("modelImg");
const modelVideoUrlInput = document.getElementById("modelVideoUrl");
const mediaPreview = document.getElementById("modelMediaPreview");
const WA_NUMBER = "9647500219191";

function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, (char) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
  })[char]);
}

function releasePreviewUrls() {
  previewUrls.forEach((url) => URL.revokeObjectURL(url));
  previewUrls = [];
}

function showMessage(element, kind, text) {
  element.className = `msg ${kind}`;
  element.textContent = text;
}

function clearMessage(element) {
  element.className = "msg";
  element.textContent = "";
}

function fileType(file) {
  if (file.type.startsWith("image/")) {
    if (file.size > 10 * 1024 * 1024) throw new Error("قەبارەی وێنە نابێت لە ١٠ مێگابایت زیاتر بێت.");
    return { kind: "image", mimeType: file.type };
  }
  const extension = file.name.split(".").pop().toLowerCase();
  const mimeType = file.type || ({
    mp4: "video/mp4",
    webm: "video/webm",
    mov: "video/quicktime"
  })[extension];
  if (["video/mp4", "video/webm", "video/quicktime"].includes(mimeType)) {
    if (file.size > 100 * 1024 * 1024) throw new Error("قەبارەی ڤیدیۆ نابێت لە ١٠٠ مێگابایت زیاتر بێت.");
    return { kind: "video", mimeType };
  }
  throw new Error(`جۆری ئەم فایلە پشتیوانی ناکرێت: ${file.name}`);
}

function parseVideoUrl(value) {
  if (!value) return null;
  const url = new URL(value);
  if (url.protocol !== "https:") throw new Error("تەنها بەستەری HTTPS پشتیوانی دەکرێت.");
  const host = url.hostname.toLowerCase();
  if (host === "youtu.be") {
    const videoId = url.pathname.slice(1);
    if (!videoId) throw new Error("بەستەری YouTube دروست نییە.");
    return { type: "embed", url: `https://www.youtube.com/embed/${encodeURIComponent(videoId)}` };
  }
  if (host === "youtube.com" || host.endsWith(".youtube.com") || host === "youtube-nocookie.com" || host.endsWith(".youtube-nocookie.com")) {
    const videoId = url.pathname.startsWith("/embed/")
      ? url.pathname.slice("/embed/".length).split("/")[0]
      : url.searchParams.get("v");
    if (!videoId) throw new Error("بەستەری YouTube دروست نییە.");
    return { type: "embed", url: `https://www.youtube.com/embed/${encodeURIComponent(videoId)}` };
  }
  if (url.pathname.toLowerCase().endsWith(".mp4")) return { type: "mp4", mimeType: "video/mp4", url: url.href };
  throw new Error("بەستەرەکە دەبێت YouTube یان فایلێکی MP4 بێت.");
}

function mediaUrl(image) {
  return typeof image === "string" ? image : image?.url || "";
}

function renderMediaGallery(item) {
  const title = escapeHtml(item.title || item.name || "");
  const images = item.images || (item.img ? [item.img] : []);
  const imageMarkup = images.map((image) =>
    `<img src="${escapeHtml(mediaUrl(image))}" alt="${title}" loading="lazy" />`
  ).join("");
  const videoMarkup = (item.videos || []).map((video) => {
    if (video.type === "embed") {
      return `<div class="video-frame"><iframe src="${escapeHtml(video.url)}" title="${title}" loading="lazy" allowfullscreen></iframe></div>`;
    }
    return `<div class="video-frame"><video controls preload="metadata" poster="${escapeHtml(video.poster || "")}" playsinline>
      <source src="${escapeHtml(video.url)}"${video.mimeType ? ` type="${escapeHtml(video.mimeType)}"` : ""} />
    </video></div>`;
  }).join("");
  return `<div class="media-gallery">${imageMarkup}${videoMarkup}</div>`;
}

function renderAdminControls(item, canDelete = true) {
  if (!isAdmin) return "";
  return `<div class="card-admin-actions">
    ${canDelete ? `<button class="del-btn" data-delete-id="${escapeHtml(item.id)}" title="سڕینەوە"><i class="fa-solid fa-trash"></i></button>` : ""}
    <button class="edit-btn" data-edit-id="${escapeHtml(item.id)}" title="دەستکاریکردن"><i class="fa-solid fa-pen"></i></button>
  </div>`;
}

function renderModels() {
  const list = models.filter((model) => model.cat === currentCat);
  if (!list.length) {
    grid.innerHTML = '<div class="empty">هیچ مۆدێلێک لەم بەشەدا نییە.</div>';
    return;
  }
  grid.innerHTML = list.map((model) => `
    <div class="card">
      ${renderAdminControls(model)}
      ${renderMediaGallery(model)}
      <div class="card-body">
        <div class="card-title">${escapeHtml(model.name)}</div>
        <div class="card-meta">${escapeHtml(model.size || "قیاسی تایبەت")}</div>
        <div class="card-actions">
          <button class="btn btn-gold" data-order-name="${escapeHtml(model.name)}" data-order-size="${escapeHtml(model.size || "")}">
            <i class="fa-brands fa-whatsapp"></i> داواکردن
          </button>
        </div>
      </div>
    </div>
  `).join("");
  grid.querySelectorAll("img").forEach((image) => {
    image.addEventListener("error", () => image.remove(), { once: true });
  });
  grid.querySelectorAll("[data-edit-id]").forEach((button) => {
    button.addEventListener("click", () => editModel(button.dataset.editId));
  });
  grid.querySelectorAll("[data-delete-id]").forEach((button) => {
    button.addEventListener("click", () => deleteModel(button.dataset.deleteId));
  });
  grid.querySelectorAll("[data-order-name]").forEach((button) => {
    button.addEventListener("click", () => openOrder(
      button.dataset.orderName, button.dataset.orderSize, currentCat
    ));
  });
}

function updateAdminAvatar() {
  const avatar = profile.avatarUrl || "./logo.svg";
  document.getElementById("ownerAvatarImg").src = avatar;
  document.getElementById("ownerProfilePhoto").src = avatar;
  document.getElementById("ownerProfileName").textContent = profile.name || defaultProfile.name;
  document.getElementById("ownerProfileTitle").textContent = profile.title || defaultProfile.title;
}

function renderAdminProfilePreview(avatar) {
  const preview = document.getElementById("adminProfilePreview");
  preview.replaceChildren();
  if (avatar) {
    const image = document.createElement("img");
    image.src = avatar;
    image.alt = "پێشبینینی وێنەی پڕۆفایل";
    preview.append(image);
  } else {
    const icon = document.createElement("i");
    icon.className = "fa-solid fa-user";
    preview.append(icon);
  }
}

function updateAdminUI() {
  document.getElementById("adminBar").classList.toggle("show", isAdmin);
  renderModels();
  updateAdminAvatar();
  if (isAdmin) loadAdminProfileEditor();
}

function loadAdminProfileEditor() {
  document.getElementById("adminProfileName").value = profile.name || "";
  document.getElementById("adminProfileTitle").value = profile.title || "";
  document.getElementById("adminProfileAvatar").value = "";
  pendingAdminAvatar = undefined;
  clearMessage(profileMessage);
  renderAdminProfilePreview(profile.avatarUrl);
}

function openModal(id) {
  document.getElementById(id).classList.add("show");
}

function closeModal(id) {
  document.getElementById(id).classList.remove("show");
}

function makePendingMedia(file, type) {
  const previewUrl = URL.createObjectURL(file);
  previewUrls.push(previewUrl);
  return { file, previewUrl, type };
}

function mediaForPreview(image) {
  return image?.previewUrl || mediaUrl(image);
}

function renderExistingMedia() {
  const mediaList = document.getElementById("modelExistingMedia");
  const entries = [
    ...retainedImages.map((media, index) => ({ kind: "image", index, media })),
    ...retainedVideos.map((media, index) => ({ kind: "video", index, media }))
  ];
  mediaList.innerHTML = entries.map(({ kind, index, media }) => {
    const preview = kind === "image"
      ? renderMediaGallery({ images: [mediaForPreview(media)] })
      : renderMediaGallery({ videos: [{ ...media, url: media.previewUrl || media.url }] });
    return `<div class="media-edit-item">
      ${preview}
      <div class="media-edit-controls">
        <label class="media-replace-label"><i class="fa-solid fa-rotate"></i> گۆڕین
          <input type="file" accept="image/*,video/mp4,video/webm,video/quicktime" data-replace-kind="${kind}" data-replace-index="${index}" />
        </label>
        <button type="button" class="media-remove-btn" data-remove-kind="${kind}" data-remove-index="${index}">
          <i class="fa-solid fa-trash"></i> سڕینەوە
        </button>
      </div>
    </div>`;
  }).join("");
}

function updateMediaPreview() {
  try {
    const images = [];
    const videos = [];
    for (const file of modelFilesInput.files) {
      const type = fileType(file);
      if (type.kind === "image") images.push(makePendingMedia(file, type));
      else videos.push({ ...type, ...makePendingMedia(file, type), type: "video" });
    }
    const linkedVideo = parseVideoUrl(modelVideoUrlInput.value.trim());
    if (linkedVideo) videos.push(linkedVideo);
    mediaPreview.innerHTML = renderMediaGallery({
      images: images.map((image) => image.previewUrl),
      videos: videos.map((video) => ({ ...video, url: video.previewUrl || video.url }))
    });
    mediaPreview.parentElement.hidden = !images.length && !videos.length;
    clearMessage(modelMessage);
  } catch (error) {
    mediaPreview.innerHTML = "";
    mediaPreview.parentElement.hidden = true;
    showMessage(modelMessage, "err", error.message);
  }
}

function openAdminAuthModal() {
  clearMessage(document.getElementById("authMsg"));
  openModal("authModal");
}

function openOrder(name, size, category = currentCat) {
  currentOrderCategory = category;
  document.getElementById("orderModel").value = name;
  document.getElementById("orderSize").value = size;
  const isBed = category === "beds";
  document.getElementById("orderSize").parentElement.hidden = isBed;
  document.getElementById("bedOptions").hidden = !isBed;
  document.getElementById("bedSizeSelect").value = "";
  document.getElementById("bedHeadboard").value = "";
  document.getElementById("bedStorage").value = "";
  document.getElementById("bedAddon").value = "";
  document.getElementById("orderColor").value = "";
  openModal("orderModal");
}

function safeFilename(file) {
  const extension = file.name.split(".").pop().toLowerCase().replace(/[^a-z0-9]/g, "") || "bin";
  return `${crypto.randomUUID()}.${extension}`;
}

async function uploadMedia(file, modelId, kind, mimeType) {
  const path = kind === "profile"
    ? `profiles/${modelId}/${safeFilename(file)}`
    : `models/${modelId}/${kind}/${safeFilename(file)}`;
  const objectRef = ref(storage, path);
  await uploadBytes(objectRef, file, { contentType: mimeType || file.type });
  return { url: await getDownloadURL(objectRef), storagePath: path };
}

async function persistMedia(media, modelId, kind) {
  if (!media.file) return media;
  const stored = await uploadMedia(media.file, modelId, kind, media.mimeType || media.type?.mimeType);
  if (kind === "images") return stored;
  return { type: "video", mimeType: media.mimeType || media.type?.mimeType, ...stored };
}

async function deleteMediaFiles(items) {
  const paths = items.flatMap((item) => {
    if (typeof item === "string" || !item?.storagePath) return [];
    return [item.storagePath];
  });
  await Promise.all(paths.map((path) => deleteObject(ref(storage, path))));
}

function editModel(id) {
  if (!isAdmin) return;
  const model = models.find((item) => item.id === id);
  if (!model) return;
  editingModelId = model.id;
  retainedImages = [...(model.images || (model.img ? [model.img] : []))];
  retainedVideos = (model.videos || []).map((video) => ({ ...video }));
  document.getElementById("modelName").value = model.name || "";
  document.getElementById("modelCat").value = model.cat;
  document.getElementById("modelSize").value = model.size || "";
  modelFilesInput.value = "";
  modelVideoUrlInput.value = "";
  document.getElementById("modelModalTitle").textContent = "دەستکاریکردنی مۆدێل";
  document.getElementById("existingMediaField").hidden = false;
  clearMessage(modelMessage);
  renderExistingMedia();
  updateMediaPreview();
  openModal("addModal");
}

async function deleteModel(id) {
  if (!isAdmin || !confirm("دڵنیایت لە سڕینەوەی ئەم مۆدێلە؟")) return;
  const model = models.find((item) => item.id === id);
  if (!model) return;
  try {
    await deleteDoc(doc(db, "products", id));
  } catch (error) {
    console.error("Unable to delete the product.", error);
    alert("سڕینەوەی مۆدێل سەرکەوتوو نەبوو. ڕێساکانی Firestore و Storage بپشکنە.");
    return;
  }
  try {
    await deleteMediaFiles([...(model.images || []), ...(model.videos || [])]);
  } catch (error) {
    console.error("The product was deleted, but some stored media could not be removed.", error);
    alert("بەرهەم سڕایەوە، بەڵام هەندێک فایل لە Storage نەسڕانەوە.");
  }
}

function subscribeToFirebaseData() {
  onSnapshot(collection(db, "products"), (snapshot) => {
    models = snapshot.docs.map((item) => ({ id: item.id, ...item.data() }));
    models.sort((a, b) => (b.updatedAt?.toMillis?.() || 0) - (a.updatedAt?.toMillis?.() || 0));
    renderModels();
  }, (error) => {
    console.error("Unable to load public products.", error);
    grid.innerHTML = '<div class="empty">خوێندنەوەی کەتەلۆگ سەرکەوتوو نەبوو. ڕێساکانی Firestore بپشکنە.</div>';
  });

  onSnapshot(doc(db, "settings", "public"), (snapshot) => {
    profile = snapshot.exists() ? { ...defaultProfile, ...snapshot.data() } : { ...defaultProfile };
    updateAdminAvatar();
    if (isAdmin && !document.getElementById("adminProfileForm").contains(document.activeElement)) {
      loadAdminProfileEditor();
    }
  }, (error) => {
    console.error("Unable to load the public profile.", error);
  });

  onAuthStateChanged(auth, (user) => {
    if (stopAdminListener) stopAdminListener();
    isAdmin = false;
    updateAdminUI();
    if (!user) return;

    stopAdminListener = onSnapshot(doc(db, "admins", user.uid), (snapshot) => {
      if (!snapshot.exists()) {
        isAdmin = false;
        updateAdminUI();
        signOut(auth).catch((error) => console.error("Unable to end an unauthorized session.", error));
        openAdminAuthModal();
        showMessage(document.getElementById("authMsg"), "err", "ئەم هەژمارە مۆڵەتی بەڕێوەبەری نییە.");
        return;
      }
      isAdmin = true;
      updateAdminUI();
      closeModal("authModal");
    }, (error) => {
      console.error("Unable to verify the admin account.", error);
      isAdmin = false;
      updateAdminUI();
      openAdminAuthModal();
      showMessage(document.getElementById("authMsg"), "err", "پشکنینی مۆڵەتی بەڕێوەبەر سەرکەوتوو نەبوو.");
    });
  });
}

document.querySelectorAll(".tab-btn").forEach((button) => {
  button.addEventListener("click", () => {
    document.querySelectorAll(".tab-btn").forEach((tab) => tab.classList.remove("active"));
    button.classList.add("active");
    currentCat = button.dataset.cat;
    renderModels();
  });
});

document.getElementById("ownerProfileBtn").addEventListener("click", () => openModal("ownerProfileModal"));
document.getElementById("ownerAdminAuthBtn").addEventListener("click", () => {
  closeModal("ownerProfileModal");
  openAdminAuthModal();
});
document.getElementById("ownerProfileModal").addEventListener("click", (event) => {
  if (event.target === event.currentTarget) closeModal("ownerProfileModal");
});
document.addEventListener("keydown", (event) => {
  if (event.key === "Escape") {
    ["ownerProfileModal", "authModal", "addModal", "orderModal"].forEach(closeModal);
  }
});

document.getElementById("logoutBtn").addEventListener("click", () => {
  signOut(auth).catch((error) => {
    console.error("Unable to sign out.", error);
    alert("چوونەدەرەوە سەرکەوتوو نەبوو.");
  });
});

document.getElementById("authForm").addEventListener("submit", async (event) => {
  event.preventDefault();
  const email = document.getElementById("authEmail").value.trim();
  const password = document.getElementById("authPassword").value;
  const message = document.getElementById("authMsg");
  try {
    await signInWithEmailAndPassword(auth, email, password);
  } catch (error) {
    console.error("Admin sign-in failed.", error);
    showMessage(message, "err", "ئیمەیڵ یان وشەی نهێنی هەڵەیە، یان Firebase Auth چالاک نییە.");
  }
});

document.getElementById("adminProfileAvatar").addEventListener("change", (event) => {
  const file = event.currentTarget.files[0];
  if (!file) return;
  if (!file.type.startsWith("image/")) {
    showMessage(profileMessage, "err", "تکایە فایلێکی وێنە هەڵبژێرە.");
    event.currentTarget.value = "";
    return;
  }
  if (file.size > 5 * 1024 * 1024) {
    showMessage(profileMessage, "err", "قەبارەی وێنە نابێت لە ٥ مێگابایت زیاتر بێت.");
    event.currentTarget.value = "";
    return;
  }
  pendingAdminAvatar = file;
  renderAdminProfilePreview(URL.createObjectURL(file));
  clearMessage(profileMessage);
});

document.getElementById("removeAdminAvatarBtn").addEventListener("click", () => {
  pendingAdminAvatar = null;
  document.getElementById("adminProfileAvatar").value = "";
  renderAdminProfilePreview("");
  clearMessage(profileMessage);
});

document.getElementById("adminProfileForm").addEventListener("submit", async (event) => {
  event.preventDefault();
  if (!isAdmin || !auth.currentUser) return;
  clearMessage(profileMessage);
  const previous = profile;
  let cleanupFailed = false;
  let uploadedAvatarPath = "";
  let avatarUrl = previous.avatarUrl || "";
  let avatarStoragePath = previous.avatarStoragePath || "";
  try {
    if (pendingAdminAvatar instanceof File) {
      const uploaded = await uploadMedia(pendingAdminAvatar, auth.currentUser.uid, "profile", pendingAdminAvatar.type);
      avatarUrl = uploaded.url;
      avatarStoragePath = uploaded.storagePath;
      uploadedAvatarPath = uploaded.storagePath;
    } else if (pendingAdminAvatar === null) {
      avatarUrl = "";
      avatarStoragePath = "";
    }
    const nextProfile = {
      name: document.getElementById("adminProfileName").value.trim(),
      title: document.getElementById("adminProfileTitle").value.trim(),
      avatarUrl,
      avatarStoragePath,
      updatedAt: serverTimestamp()
    };
    await setDoc(doc(db, "settings", "public"), nextProfile);
    if (previous.avatarStoragePath && previous.avatarStoragePath !== avatarStoragePath) {
      try {
        await deleteObject(ref(storage, previous.avatarStoragePath));
      } catch (cleanupError) {
        console.error("Profile saved, but the previous avatar could not be removed.", cleanupError);
        cleanupFailed = true;
      }
    }
    profile = nextProfile;
    pendingAdminAvatar = undefined;
    updateAdminAvatar();
    document.getElementById("adminProfileAvatar").value = "";
    renderAdminProfilePreview(avatarUrl);
    showMessage(
      profileMessage,
      cleanupFailed ? "err" : "ok",
      cleanupFailed
        ? "پڕۆفایل پاشەکەوت کرا، بەڵام وێنەی پڕۆفایلی کۆن لە Storage نەسڕایەوە."
        : "پڕۆفایل پاشەکەوت کرا."
    );
  } catch (error) {
    console.error("Unable to save the admin profile.", error);
    if (uploadedAvatarPath) {
      try {
        await deleteObject(ref(storage, uploadedAvatarPath));
      } catch (cleanupError) {
        console.error("Unable to clean up an unused profile avatar upload.", cleanupError);
      }
    }
    showMessage(profileMessage, "err", "پاشەکەوتکردنی پڕۆفایل سەرکەوتوو نەبوو. ڕێساکانی Firebase و قەبارەی فایل بپشکنە.");
  }
});

document.getElementById("addModelBtn").addEventListener("click", () => {
  editingModelId = null;
  retainedImages = [];
  retainedVideos = [];
  releasePreviewUrls();
  document.getElementById("addForm").reset();
  document.getElementById("modelCat").value = currentCat;
  document.getElementById("modelModalTitle").textContent = "زیادکردنی مۆدێلی نوێ";
  document.getElementById("existingMediaField").hidden = true;
  clearMessage(modelMessage);
  renderExistingMedia();
  updateMediaPreview();
  openModal("addModal");
});

modelFilesInput.addEventListener("change", updateMediaPreview);
modelVideoUrlInput.addEventListener("input", updateMediaPreview);

document.getElementById("modelExistingMedia").addEventListener("click", (event) => {
  const button = event.target.closest("[data-remove-kind]");
  if (!button) return;
  const media = button.dataset.removeKind === "image" ? retainedImages : retainedVideos;
  const removed = media.splice(Number(button.dataset.removeIndex), 1)[0];
  if (removed?.previewUrl) URL.revokeObjectURL(removed.previewUrl);
  renderExistingMedia();
});

document.getElementById("modelExistingMedia").addEventListener("change", (event) => {
  const input = event.target.closest("[data-replace-kind]");
  const file = input?.files[0];
  if (!file) return;
  try {
    const type = fileType(file);
    const kind = input.dataset.replaceKind;
    const source = kind === "image" ? retainedImages : retainedVideos;
    const replacement = makePendingMedia(file, type);
    source.splice(Number(input.dataset.replaceIndex), 1);
    if (type.kind === "image") retainedImages.push(replacement);
    else retainedVideos.push({ ...replacement, type: "video", mimeType: type.mimeType });
    renderExistingMedia();
    clearMessage(modelMessage);
  } catch (error) {
    showMessage(modelMessage, "err", error.message);
  }
});

document.getElementById("addForm").addEventListener("submit", async (event) => {
  event.preventDefault();
  if (!isAdmin) return;
  const name = document.getElementById("modelName").value.trim();
  const cat = document.getElementById("modelCat").value;
  const size = document.getElementById("modelSize").value.trim();
  const docRef = editingModelId ? doc(db, "products", editingModelId) : doc(collection(db, "products"));
  const original = models.find((model) => model.id === editingModelId);
  let uploadedMedia = [];
  let committed = false;
  try {
    const images = [...retainedImages];
    const videos = retainedVideos.map((video) => ({ ...video }));
    for (const file of modelFilesInput.files) {
      const type = fileType(file);
      const pending = makePendingMedia(file, type);
      if (type.kind === "image") images.push(pending);
      else videos.push({ ...pending, type: "video", mimeType: type.mimeType });
    }
    const linkedVideo = parseVideoUrl(modelVideoUrlInput.value.trim());
    if (linkedVideo) videos.push(linkedVideo);
    if (!images.length && !videos.length) throw new Error("لانیکەم یەک وێنە یان ڤیدیۆ زیاد بکە.");
    const imageResults = await Promise.allSettled(images.map((image) => persistMedia(image, docRef.id, "images")));
    const savedImages = imageResults.filter((result) => result.status === "fulfilled").map((result) => result.value);
    uploadedMedia.push(...savedImages.filter((media) => media.storagePath));
    const imageFailure = imageResults.find((result) => result.status === "rejected");
    if (imageFailure) throw imageFailure.reason;
    const videoResults = await Promise.allSettled(videos.map((video) => persistMedia(video, docRef.id, "videos")));
    const savedVideos = videoResults.filter((result) => result.status === "fulfilled").map((result) => result.value);
    uploadedMedia.push(...savedVideos.filter((media) => media.storagePath));
    const videoFailure = videoResults.find((result) => result.status === "rejected");
    if (videoFailure) throw videoFailure.reason;
    const model = {
      name, cat, size, images: savedImages, videos: savedVideos,
      createdAt: original?.createdAt || serverTimestamp(),
      updatedAt: serverTimestamp()
    };
    const keptPaths = new Set([...savedImages, ...savedVideos].map((item) => item.storagePath).filter(Boolean));
    const removedMedia = [...(original?.images || []), ...(original?.videos || [])]
      .filter((item) => item?.storagePath && !keptPaths.has(item.storagePath));
    await setDoc(docRef, model);
    committed = true;
    try {
      await deleteMediaFiles(removedMedia);
    } catch (cleanupError) {
      console.error("Product saved, but some replaced media could not be removed.", cleanupError);
      alert("بەرهەم پاشەکەوت کرا، بەڵام هەندێک میدیای کۆن لە Storage نەسڕایەوە.");
    }
    currentCat = cat;
    document.querySelectorAll(".tab-btn").forEach((button) => {
      button.classList.toggle("active", button.dataset.cat === cat);
    });
    document.getElementById("addForm").reset();
    editingModelId = null;
    retainedImages = [];
    retainedVideos = [];
    document.getElementById("existingMediaField").hidden = true;
    renderExistingMedia();
    updateMediaPreview();
    closeModal("addModal");
    renderModels();
  } catch (error) {
    console.error("Unable to save the product.", error);
    if (!committed && uploadedMedia.length) {
      try {
        await deleteMediaFiles(uploadedMedia);
      } catch (cleanupError) {
        console.error("Unable to clean up product media after a failed save.", cleanupError);
      }
    }
    showMessage(modelMessage, "err", error.message || "پاشەکەوتکردنی مۆدێل سەرکەوتوو نەبوو. Firestore و Storage بپشکنە.");
  }
});

document.getElementById("orderForm").addEventListener("submit", (event) => {
  event.preventDefault();
  const model = document.getElementById("orderModel").value;
  const fabric = document.getElementById("fabricSelect").value;
  const color = document.getElementById("orderColor").value.trim();
  const size = currentOrderCategory === "beds"
    ? document.getElementById("bedSizeSelect").value
    : document.getElementById("orderSize").value.trim();
  let text = `سڵاو، داواکاری قەنەفە لە کارگەی قەنەفەی شکار:%0Aمۆدێل: ${encodeURIComponent(model)}%0Aقوماش: ${encodeURIComponent(fabric)}%0Aڕەنگ: ${encodeURIComponent(color)}%0Aقیاس: ${encodeURIComponent(size || "دیاریکراو نییە")}`;
  if (currentOrderCategory === "beds") {
    const headboard = document.getElementById("bedHeadboard").value;
    const storageOption = document.getElementById("bedStorage").value;
    const addon = document.getElementById("bedAddon").value;
    text += `%0Aشێوازی سەربان: ${encodeURIComponent(headboard || "دیاریکراو نییە")}%0Aسندوقی هەڵگرتن: ${encodeURIComponent(storageOption || "دیاریکراو نییە")}%0Aزیادەکراو: ${encodeURIComponent(addon || "هیچکام")}`;
  }
  window.open(`https://wa.me/${WA_NUMBER}?text=${text}`, "_blank");
  closeModal("orderModal");
});

if (!config || !config.apiKey || !config.projectId || config.apiKey === "YOUR_API_KEY") {
  grid.innerHTML = '<div class="empty">Firebase ئامادە نییە. ڕێنمایی README.md بخوێنەوە و firebase-config.js ڕێک بخە.</div>';
  document.getElementById("authSubmitBtn").disabled = true;
} else {
  const app = initializeApp(config);
  db = getFirestore(app);
  auth = getAuth(app);
  storage = getStorage(app);
  subscribeToFirebaseData();
}

if ("serviceWorker" in navigator) {
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("./sw.js").catch((error) => {
      console.error("Service worker registration failed.", error);
    });
  });
}
