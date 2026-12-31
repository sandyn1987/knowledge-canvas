import { defineConfig } from 'vite';

export default defineConfig({
  base: './',
  plugins: [{
    name: 'renderer-content-security-policy',
    apply: 'build',
    transformIndexHtml: () => [{
      tag: 'meta',
      attrs: {
        'http-equiv': 'Content-Security-Policy',
        content: "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; base-uri 'none'; form-action 'none'",
      },
      injectTo: 'head-prepend',
    }],
  }],
  build: {
    rolldownOptions: {
      // The renderer is a client-only application.
      checks: { moduleLevelDirective: false },
      output: {
        codeSplitting: {
          groups: [
            { name: 'react', test: /[\\/]node_modules[\\/](react|react-dom|scheduler)[\\/]/ },
            { name: 'canvas', test: /[\\/]node_modules[\\/](@xyflow|d3-)/ },
          ],
        },
      },
    },
  },
});
