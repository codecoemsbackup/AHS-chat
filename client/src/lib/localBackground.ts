const DATABASE_NAME = "ahs-chat-local-settings";
const STORE_NAME = "settings";
const BACKGROUND_KEY = "website-background";
const ALLOWED_BACKGROUND_TYPES = new Set([
  "image/png",
  "image/jpeg",
  "image/webp",
  "image/gif",
  "video/mp4",
]);

let currentObjectUrl: string | null = null;
let currentVideo: HTMLVideoElement | null = null;

function openDatabase(): Promise<IDBDatabase> {
  if (!("indexedDB" in window)) {
    return Promise.reject(new Error("Local image storage is not available in this browser"));
  }
  return new Promise<IDBDatabase>((resolve, reject) => {
    const request = window.indexedDB.open(DATABASE_NAME, 1);
    request.onupgradeneeded = () => {
      request.result.createObjectStore(STORE_NAME);
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error("Couldn't open local image storage"));
    request.onblocked = () => reject(new Error("Local image storage is blocked by another tab"));
  });
}

function applyBackground(image: Blob | null) {
  const root = document.documentElement;
  currentVideo?.remove();
  currentVideo = null;
  if (currentObjectUrl) URL.revokeObjectURL(currentObjectUrl);
  currentObjectUrl = image ? URL.createObjectURL(image) : null;

  if (currentObjectUrl && image?.type === "video/mp4") {
    currentVideo = document.createElement("video");
    currentVideo.id = "local-background-video";
    currentVideo.src = currentObjectUrl;
    currentVideo.autoplay = true;
    currentVideo.muted = true;
    currentVideo.loop = true;
    currentVideo.playsInline = true;
    document.body.prepend(currentVideo);
    root.style.removeProperty("--local-background-image");
  } else if (currentObjectUrl) {
    root.style.setProperty("--local-background-image", `url("${currentObjectUrl}")`);
  } else {
    root.style.removeProperty("--local-background-image");
  }
  root.classList.toggle("has-local-background", currentObjectUrl !== null);
  root.classList.toggle("has-local-background-video", currentVideo !== null);
}

export async function saveLocalBackground(file: File): Promise<void> {
  if (!ALLOWED_BACKGROUND_TYPES.has(file.type)) {
    throw new Error("Choose a PNG, JPEG, WebP, GIF, or MP4 file");
  }

  const database = await openDatabase();
  await new Promise<void>((resolve, reject) => {
    const transaction = database.transaction(STORE_NAME, "readwrite");
    transaction.objectStore(STORE_NAME).put(file, BACKGROUND_KEY);
    transaction.oncomplete = () => {
      database.close();
      resolve();
    };
    transaction.onerror = () => {
      database.close();
      reject(localStorageError(transaction.error, "Couldn't save the local background"));
    };
    transaction.onabort = () => {
      database.close();
      reject(localStorageError(transaction.error, "Couldn't save the local background"));
    };
  });
  applyBackground(file);
}

function localStorageError(error: DOMException | null, fallbackMessage: string) {
  if (error?.name === "QuotaExceededError") {
    return new Error("The browser is out of local storage space. Free up browser storage and try again.");
  }
  return error || new Error(fallbackMessage);
}

export async function clearLocalBackground(): Promise<void> {
  const database = await openDatabase();
  await new Promise<void>((resolve, reject) => {
    const transaction = database.transaction(STORE_NAME, "readwrite");
    transaction.objectStore(STORE_NAME).delete(BACKGROUND_KEY);
    transaction.oncomplete = () => {
      database.close();
      resolve();
    };
    transaction.onerror = () => {
      database.close();
      reject(transaction.error || new Error("Couldn't remove the local background"));
    };
    transaction.onabort = () => {
      database.close();
      reject(transaction.error || new Error("Couldn't remove the local background"));
    };
  });
  applyBackground(null);
}

export async function hasLocalBackground(): Promise<boolean> {
  const database = await openDatabase();
  return new Promise((resolve, reject) => {
    const transaction = database.transaction(STORE_NAME, "readonly");
    const request = transaction.objectStore(STORE_NAME).getKey(BACKGROUND_KEY);
    request.onsuccess = () => {
      const exists = request.result !== undefined;
      transaction.oncomplete = () => {
        database.close();
        resolve(exists);
      };
    };
    request.onerror = () => {
      database.close();
      reject(request.error || new Error("Couldn't read the local background"));
    };
    transaction.onabort = () => {
      database.close();
      reject(transaction.error || new Error("Couldn't read the local background"));
    };
  });
}

export async function loadLocalBackground(): Promise<void> {
  const database = await openDatabase();
  const image = await new Promise<Blob | undefined>((resolve, reject) => {
    const transaction = database.transaction(STORE_NAME, "readonly");
    const request = transaction.objectStore(STORE_NAME).get(BACKGROUND_KEY);
    request.onsuccess = () => {
      const storedImage = request.result instanceof Blob ? request.result : undefined;
      transaction.oncomplete = () => {
        database.close();
        resolve(storedImage);
      };
    };
    request.onerror = () => {
      database.close();
      reject(request.error || new Error("Couldn't read the local background"));
    };
    transaction.onabort = () => {
      database.close();
      reject(transaction.error || new Error("Couldn't read the local background"));
    };
  });
  applyBackground(image || null);
}
