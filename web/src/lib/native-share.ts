import { appendPlayStoreLink } from "./share-format";

type AndroidShareBridge = {
  share(title: string, text: string, url: string): void;
  sharePDF(base64Pdf: string, fileName: string): void;
  shareImage(base64Image: string, fileName: string, title: string, text: string): void;
  showInterstitial(requestId: string): void;
  cancelInterstitial(requestId: string): void;
  showQuizInterstitial(requestId: string): void;
  cancelQuizInterstitial(requestId: string): void;
  showRewardedAd(requestId: string): void;
  cancelRewardedAd(requestId: string): void;
};

const adRequests = new Map<string, (shown: boolean) => void>();
const rewardRequests = new Map<string, (rewarded: boolean) => void>();
const adTimeouts = new Map<string, number>();
const rewardTimeouts = new Map<string, number>();

declare global {
  interface Window {
    AndroidShare?: AndroidShareBridge;
    rmccHandleBack?: () => boolean;
    onNativeAdShown?: (requestId: string) => void;
    onNativeAdResult?: (requestId: string, shown: boolean) => void;
    onNativeRewardShown?: (requestId: string) => void;
    onNativeRewardResult?: (requestId: string, rewarded: boolean) => void;
  }
}

if (typeof window !== "undefined") {
  window.onNativeAdShown = (requestId) => {
    const timeout = adTimeouts.get(requestId);
    if (timeout !== undefined) window.clearTimeout(timeout);
    adTimeouts.delete(requestId);
  };
  window.onNativeAdResult = (requestId, shown) => {
    const resolve = adRequests.get(requestId);
    if (resolve) {
      adRequests.delete(requestId);
      const timeout = adTimeouts.get(requestId);
      if (timeout !== undefined) window.clearTimeout(timeout);
      adTimeouts.delete(requestId);
      resolve(shown);
    }
  };
  window.onNativeRewardResult = (requestId, rewarded) => {
    const resolve = rewardRequests.get(requestId);
    if (resolve) {
      rewardRequests.delete(requestId);
      const timeout = rewardTimeouts.get(requestId);
      if (timeout !== undefined) window.clearTimeout(timeout);
      rewardTimeouts.delete(requestId);
      resolve(rewarded);
    }
  };
  window.onNativeRewardShown = (requestId) => {
    const timeout = rewardTimeouts.get(requestId);
    if (timeout !== undefined) window.clearTimeout(timeout);
    rewardTimeouts.delete(requestId);
  };
}

function requestInterstitial(
  show: (requestId: string) => void,
  cancel: (requestId: string) => void,
): Promise<boolean> {
  if (!window.AndroidShare) return Promise.resolve(false);
  const requestId = crypto.randomUUID();
  return new Promise((resolve) => {
    const timeout = window.setTimeout(() => {
      adRequests.delete(requestId);
      adTimeouts.delete(requestId);
      try {
        cancel(requestId);
      } catch {
        resolve(false);
        return;
      }
      resolve(false);
    }, 12_000);
    adTimeouts.set(requestId, timeout);
    adRequests.set(requestId, (shown) => {
      window.clearTimeout(timeout);
      adTimeouts.delete(requestId);
      resolve(shown);
    });
    try {
      show(requestId);
    } catch {
      window.clearTimeout(timeout);
      adTimeouts.delete(requestId);
      adRequests.delete(requestId);
      resolve(false);
    }
  });
}

export function requestAdBeforeShare(): Promise<boolean> {
  return requestInterstitial(
    (requestId) => window.AndroidShare?.showInterstitial(requestId),
    (requestId) => window.AndroidShare?.cancelInterstitial(requestId),
  );
}

export function requestQuizInterstitial(): Promise<boolean> {
  return requestInterstitial(
    (requestId) => window.AndroidShare?.showQuizInterstitial(requestId),
    (requestId) => window.AndroidShare?.cancelQuizInterstitial(requestId),
  );
}

export function requestRewardedHint(): Promise<boolean> {
  const androidShare = window.AndroidShare;
  if (!androidShare) return Promise.resolve(false);
  const requestId = crypto.randomUUID();
  return new Promise((resolve) => {
    const timeout = window.setTimeout(() => {
      rewardRequests.delete(requestId);
      rewardTimeouts.delete(requestId);
      try {
        androidShare.cancelRewardedAd(requestId);
      } catch {
        resolve(false);
        return;
      }
      resolve(false);
    }, 12_000);
    rewardTimeouts.set(requestId, timeout);
    rewardRequests.set(requestId, (rewarded) => {
      window.clearTimeout(timeout);
      rewardTimeouts.delete(requestId);
      resolve(rewarded);
    });
    try {
      androidShare.showRewardedAd(requestId);
    } catch {
      window.clearTimeout(timeout);
      rewardTimeouts.delete(requestId);
      rewardRequests.delete(requestId);
      resolve(false);
    }
  });
}

export async function shareText(title: string, text: string): Promise<void> {
  const shareBody = appendPlayStoreLink(text);
  if (window.AndroidShare) {
    window.AndroidShare.share(title, shareBody, "");
    return;
  }
  if (navigator.share) {
    await navigator.share({ title, text: shareBody });
    return;
  }
  await navigator.clipboard.writeText(`${title}\n\n${shareBody}`);
}

export async function shareImage(blob: Blob, fileName: string, title: string, text: string): Promise<boolean> {
  const file = new File([blob], fileName, { type: blob.type || "image/png" });
  if (window.AndroidShare) {
    const base64Image = await readBlobAsDataUrl(blob);
    window.AndroidShare.shareImage(base64Image, fileName, title, appendPlayStoreLink(text));
    return true;
  }
  if (navigator.share && navigator.canShare?.({ files: [file] })) {
    await navigator.share({ files: [file], title, text: appendPlayStoreLink(text) });
    return true;
  }

  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = fileName;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
  if (navigator.share) {
    await navigator.share({ title, text: appendPlayStoreLink(text) });
    return false;
  }
  await navigator.clipboard.writeText(`${title}\n\n${appendPlayStoreLink(text)}`);
  return false;
}

function readBlobAsDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("Could not prepare the file for sharing."));
    reader.onload = () => resolve(String(reader.result));
    reader.readAsDataURL(blob);
  });
}

export async function sharePdf(blob: Blob, fileName: string): Promise<void> {
  if (window.AndroidShare) {
    const base64 = await readBlobAsDataUrl(blob);
    window.AndroidShare.sharePDF(base64, fileName);
    return;
  }
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = fileName;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
}
