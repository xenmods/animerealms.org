// In-memory sync store to bridge browser OAuth session to desktop Tauri webview

export interface DesktopSessionData {
  token?: string;
  cookies?: Array<{ name: string; value: string }>;
  user?: any;
  timestamp: number;
}

let latestSessionData: DesktopSessionData | null = null;

export function setDesktopSession(data: {
  token?: string;
  cookies?: Array<{ name: string; value: string }>;
  user?: any;
}) {
  latestSessionData = {
    ...data,
    timestamp: Date.now(),
  };
}

export function getDesktopSession(): DesktopSessionData | null {
  if (latestSessionData && Date.now() - latestSessionData.timestamp > 300000) {
    latestSessionData = null;
  }
  return latestSessionData;
}
