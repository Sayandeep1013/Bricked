import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.sayandeep.bricked',
  appName: 'Bricked',
  webDir: 'dist',
  backgroundColor: '#E3DC4E',
  android: {
    backgroundColor: '#E3DC4E',
    // The game is fully offline; no mixed content or remote debugging in release builds.
    allowMixedContent: false,
  },
  plugins: {
    // The game hides the status bar; whenever Android shows it (swipe, older versions) it is mustard with dark icons.
    StatusBar: {
      overlaysWebView: false,
      backgroundColor: '#E3DC4E',
      style: 'LIGHT',
    },
  },
};

export default config;
