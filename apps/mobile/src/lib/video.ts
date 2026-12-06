import * as WebBrowser from "expo-web-browser";

/** Abre un vídeo (YouTube, TikTok, Instagram u otro) en el navegador integrado de iOS. */
export function openVideo(url: string) {
  return WebBrowser.openBrowserAsync(url, { presentationStyle: WebBrowser.WebBrowserPresentationStyle.PAGE_SHEET });
}
