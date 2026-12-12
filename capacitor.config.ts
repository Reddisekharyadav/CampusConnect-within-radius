import type { CapacitorConfig } from "@capacitor/cli";

const allowCleartext = process.env.CAPACITOR_ALLOW_CLEARTEXT === "true";

const config: CapacitorConfig = {
  appId: "com.campusradius.pwa",
  appName: "CampusRadius",
  webDir: "dist",
  server: {
    // Serving the bundled app over https://localhost keeps Geolocation, Web Crypto,
    // Service Workers, and Clipboard/QR APIs in a secure context inside mobile WebViews.
    androidScheme: "https",
    iosScheme: "https",
    cleartext: allowCleartext,
  },
  android: {
    allowMixedContent: allowCleartext,
    captureInput: true,
    webContentsDebuggingEnabled: false,
  },
  ios: {
    contentInset: "automatic",
    allowsLinkPreview: false,
    scrollEnabled: true,
  },
};

export default config;
