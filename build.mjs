import { build } from 'esbuild';
import { writeFileSync } from 'fs';
import qrcode from 'qrcode-generator';

// 접속 주소 (배포 주소가 바뀌면 여기만 고치고 다시 빌드)
const SITE_URL = process.env.SITE_URL || 'https://stat-typing-1207.vercel.app/';

// QR 코드를 미리 SVG로 만들어 둠
const qr = qrcode(0, 'M');
qr.addData(SITE_URL);
qr.make();
const n = qr.getModuleCount();
let d = '';
for (let y = 0; y < n; y++) {
  for (let x = 0; x < n; x++) {
    if (!qr.isDark(y, x)) continue;
    let w = 1;
    while (x + w < n && qr.isDark(y, x + w)) w++;
    d += `M${x + 1} ${y + 1}h${w}v1h-${w}z`;
    x += w - 1;
  }
}
const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${n + 2} ${n + 2}" shape-rendering="crispEdges"><path d="${d}"/></svg>`;
writeFileSync('src/qr.gen.js', `export const SITE_URL = ${JSON.stringify(SITE_URL)};\nexport const QR_SVG = ${JSON.stringify(svg)};\n`);

// Firebase는 Google 공식 CDN에서 불러옴 (배포 파일을 작게 유지)
const V = '13.4.0';
const cdn = { 'firebase/app': 'firebase-app.js', 'firebase/database': 'firebase-database.js' };
const LOCAL = !!process.env.LOCAL; // 시험용: Firebase를 파일 안에 포함
await build({
  entryPoints: { player: 'src/player.js', admin: 'src/admin.js', screen: 'src/screen.js' },
  bundle: true, format: 'esm', minify: true, splitting: false, outdir: LOCAL ? 'test/build/js' : 'public/js', target: 'es2020', charset: 'utf8',
  plugins: LOCAL ? [] : [{ name: 'cdn', setup(b) { b.onResolve({ filter: /^firebase\/(app|database)$/ }, (a) => ({ path: `https://www.gstatic.com/firebasejs/${V}/${cdn[a.path]}`, external: true })); } }],
});
console.log('build ok', SITE_URL, svg.length);
