import { build } from 'esbuild';
await build({
  entryPoints: { player: 'src/player.js', admin: 'src/admin.js', screen: 'src/screen.js' },
  bundle: true, format: 'esm', minify: true, splitting: true, outdir: 'public/js', target: 'es2020',
});
console.log('build ok');
