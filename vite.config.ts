import { defineConfig } from 'vitest/config';
import { loadEnv, type Plugin } from 'vite';

/**
 * ads.txt for AdSense: generated into the build only when VITE_ADSENSE_CLIENT is set
 * ("google.com, pub-…, DIRECT, f08c47fec0942fa0"), so the owner never edits it by hand.
 */
function adsTxt(client: string): Plugin {
  return {
    name: 'sasta-ads-txt',
    apply: 'build',
    generateBundle() {
      const m = /^(?:ca-)?(pub-\d{10,20})$/.exec(client.trim());
      if (!m) return;
      this.emitFile({ type: 'asset', fileName: 'ads.txt', source: `google.com, ${m[1]}, DIRECT, f08c47fec0942fa0\n` });
    },
  };
}

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), 'VITE_');
  return {
    base: './',
    plugins: [adsTxt(env.VITE_ADSENSE_CLIENT ?? process.env.VITE_ADSENSE_CLIENT ?? '')],
    build: {
      target: 'es2022',
      chunkSizeWarningLimit: 6000, // the lazily loaded Rapier chunk inlines its WASM as base64
      rollupOptions: {
        output: {
          manualChunks(id) {
            if (id.includes('@dimforge/rapier3d')) return 'rapier';
            if (id.includes('node_modules/three')) return 'three';
            // accounts SDK: a lazy chunk of its own (only loads when the account panel is used)
            if (id.includes('node_modules/firebase') || id.includes('node_modules/@firebase')) return 'firebase';
            return undefined;
          },
        },
      },
    },
    test: {
      include: ['tests/**/*.test.ts'],
      environment: 'node',
    },
  };
});
