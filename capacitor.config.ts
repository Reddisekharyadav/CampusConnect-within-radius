import type { CapacitorConfig } from "@capacitor/cli";

const allowCleartext = process.env.CAPACITOR_ALLOW_CLEARTEXT === "true";

const config: CapacitorConfig = {
  appId: "com.campusradius.pwa",
  appName: "CampusRadius",
  webDir: "dist",
  server: {
    // Serving the bundled app over https://localhost keeps Geolocation, Web Crypto,
    // Service Workers, and Clipboard/QR APIs in a secure context inside Android WebView.
    androidScheme: "https",
    cleartext: allowCleartext,
  },
  android: {
    allowMixedContent: allowCleartext,
    captureInput: true,
    webContentsDebuggingEnabled: false,
  },
};

export default config;
